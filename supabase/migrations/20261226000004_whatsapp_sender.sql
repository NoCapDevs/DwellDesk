-- WhatsApp assistant, task 3: no alert is missed. An alert is tried until Meta says it was
-- delivered or the thing it is about has been dealt with; until then it shows on the web.
-- Spec: docs/specs/2026-12-26-wa-task-3-sender/spec.md

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.wa_messages
  add column priority     smallint not null default 2 check (priority between 1 and 3),
  add column about_id     uuid,                            -- the payment, handover, … it is about
  add column first_try_at timestamptz,
  add column stuck        boolean not null default false,  -- trying again soon can't help
  drop constraint wa_messages_send_status_check,
  add constraint wa_messages_send_status_check check (send_status in
    ('queued', 'reserved', 'sent', 'delivered', 'read', 'failed', 'unclear', 'skipped'));
update public.wa_messages
set about_id = split_part(dedupe_key, ':', 2)::uuid, first_try_at = case when attempts > 0 then created_at end
where kind = 'alert' and split_part(dedupe_key, ':', 2) ~ '^[0-9a-f-]{36}$';
drop index public.wa_messages_outbox_idx;
create index wa_messages_outbox_idx on public.wa_messages (next_try_at)
  where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear');
create index wa_messages_about_idx on public.wa_messages (about_id) where kind = 'alert';

-- Since when this phone has wanted alerts: connecting, or START, never brings a flood of old ones.
alter table public.wa_identities add column alerts_since timestamptz not null default now();
update public.wa_identities set alerts_since = coalesce(linked_at, created_at);
create or replace function public.wa_alerts_since()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.alerts_since := now();
  return new;
end;
$$;
create trigger wa_identities_since before update on public.wa_identities
  for each row when ((new.wa_id is not null and new.wa_id is distinct from old.wa_id)
                     or (new.alerts_on and not old.alerts_on))
  execute function public.wa_alerts_since();

-- ---------------------------------------------------------------------------
-- Sending hours: 9 am up to 8 pm in India. Replies don't use this.
-- ---------------------------------------------------------------------------
create or replace function public.wa_open_hours(p_at timestamptz)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (p_at at time zone 'Asia/Kolkata')::time >= time '09:00'
     and (p_at at time zone 'Asia/Kolkata')::time <  time '20:00';
$$;

-- 1, 5 and 30 minutes, then every hour.
create or replace function public.wa_alert_backoff(p_attempts integer)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case when p_attempts <= 3 then public.wa_backoff(p_attempts) else interval '1 hour' end;
$$;

-- ---------------------------------------------------------------------------
-- What an alert is about. Null once it has been dealt with. Anything else is the event's name:
-- a different name (a new leaving date) is a different event.
-- ---------------------------------------------------------------------------
create or replace function public.wa_event(p_template text, p_about uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case p_template
    when 'dd_payment_waiting' then (
      select p.id::text from public.payments p
      where p.id = p_about and p.status = 'pending' and p.handover_id is null)
    when 'dd_cash_handover' then (
      select h.id::text from public.cash_handovers h
      where h.id = p_about and exists (
        select 1 from public.payments p where p.handover_id = h.id and p.status = 'pending'))
    when 'dd_rate_waiting' then (
      select r.id::text from public.rate_decisions r where r.id = p_about and r.status = 'waiting')
    when 'dd_notice_waiting' then (
      select t.id || ':' || t.notice_request_on || ':' || coalesce(extract(epoch from t.notice_requested_at)::text, '')
      from public.tenancies t where t.id = p_about and t.notice_request_on is not null)
    when 'dd_complaint_new' then (
      select c.id::text from public.complaints c where c.id = p_about and c.status = 'open')
  end;
$$;

drop function public.wa_queue_alert(uuid, uuid, public.membership_role, text, text, jsonb);
create function public.wa_queue_alert(
  p_org_id uuid, p_property_id uuid, p_role public.membership_role, p_template text, p_event text,
  p_about uuid, p_params jsonb, p_raised timestamptz, p_actor uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.wa_messages as m
    (direction, wa_id, org_id, property_id, identity_id, kind, template, params, send_status, next_try_at,
     dedupe_key, about_id, priority)
  select 'out', i.wa_id, s.org_id, s.property_id, i.id, 'alert', p_template,
         p_params || jsonb_build_object('pg', s.pg_name), 'queued', now(),
         p_template || ':' || p_event || ':' || i.user_id, p_about,
         case when p_template in ('dd_payment_waiting', 'dd_cash_handover', 'dd_rate_waiting') then 1 else 2 end
  from public.wa_pg_access a
  join public.wa_identities i on i.user_id = a.user_id
  cross join lateral public.wa_seats(a.user_id) s
  where a.org_id = p_org_id and a.property_id = p_property_id and a.role = p_role
    and s.property_id = a.property_id and s.enabled
    and i.wa_id is not null and i.alerts_on
    and p_raised >= i.alerts_since and p_raised >= a.created_at
    and i.user_id is distinct from p_actor
  -- Dealt with once, and waiting again (a complaint back to open).
  on conflict (dedupe_key) do update
    set send_status = 'queued', next_try_at = now(), attempts = 0, first_try_at = null, stuck = false,
        error = null, wa_message_id = null, updated_at = now()
    where m.send_status = 'skipped';
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Queues the alert for one thing, if it still waits and nobody has an alert for it.
create or replace function public.wa_alert_for(p_template text, p_about uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text := public.wa_event(p_template, p_about);
  v record;
  n integer := 0;
begin
  if v_event is null or exists (
       select 1 from public.wa_messages m
       where m.kind = 'alert' and m.about_id = p_about and m.template = p_template
         and starts_with(m.dedupe_key, p_template || ':' || v_event || ':')
         and m.send_status not in ('failed', 'skipped')) then
    return 0;
  end if;
  case p_template
    when 'dd_payment_waiting' then
      select * into v from public.payments where id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about,
        jsonb_build_object('name', public.wa_resident_name(v.tenancy_id), 'amount', v.amount), v.created_at, v.recorded_by);
    when 'dd_cash_handover' then
      select h.*, (select count(*) from public.payments p where p.handover_id = h.id) as n,
             (select coalesce(sum(p.amount), 0) from public.payments p where p.handover_id = h.id) as total
      into v from public.cash_handovers h where h.id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about,
        jsonb_build_object('count', v.n, 'amount', v.total), v.created_at, v.handed_by);
    when 'dd_rate_waiting' then
      select * into v from public.rate_decisions where id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about,
        jsonb_build_object('name', public.wa_resident_name(v.tenancy_id), 'amount', v.offered_rent), v.created_at, v.asked_by);
    when 'dd_notice_waiting' then
      select * into v from public.tenancies where id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about,
        jsonb_build_object('name', public.wa_resident_name(v.id), 'date', v.notice_request_on),
        coalesce(v.notice_requested_at, v.updated_at), null);
    when 'dd_complaint_new' then
      select * into v from public.complaints where id = p_about;
      -- To the warden; if none can get it, to the owner. Not to whoever raised it.
      if v.raised_by_role <> 'warden' then
        n := public.wa_queue_alert(v.org_id, v.property_id, 'warden', p_template, v_event, p_about,
          jsonb_build_object('name', public.wa_resident_name(v.tenancy_id), 'category', v.category), v.created_at, null);
        if n = 0 and v.raised_by_role <> 'owner' then
          n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about,
            jsonb_build_object('name', public.wa_resident_name(v.tenancy_id), 'category', v.category), v.created_at, null);
        end if;
      end if;
  end case;
  return n;
end;
$$;

create or replace function public.wa_alert_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.wa_alert_for(case tg_table_name
    when 'payments' then 'dd_payment_waiting'
    when 'cash_handovers' then 'dd_cash_handover'
    when 'rate_decisions' then 'dd_rate_waiting'
    when 'tenancies' then 'dd_notice_waiting'
    when 'complaints' then 'dd_complaint_new' end, new.id);
  return null;
exception when others then
  -- An alert must never stop a payment, notice or complaint from being saved.
  -- wa_find_missing_alerts creates it within 5 minutes.
  raise warning 'wa alert not queued: %', sqlstate;
  return null;
end;
$$;

-- Anything waiting for a linked person that has no alert. One bad record doesn't stop the rest.
create or replace function public.wa_find_missing_alerts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  n integer := 0;
begin
  for v in
    with pgs as (
      select a.property_id, min(greatest(a.created_at, i.alerts_since)) as since
      from public.wa_pg_access a
      join public.wa_identities i on i.user_id = a.user_id and i.wa_id is not null and i.alerts_on
      join public.property_settings s on s.property_id = a.property_id and s.whatsapp_assistant
      group by a.property_id
    )
    select 'dd_payment_waiting' as template, p.id from public.payments p join pgs using (property_id)
      where p.status = 'pending' and p.handover_id is null and p.created_at >= pgs.since
    union all
    select 'dd_cash_handover', h.id from public.cash_handovers h join pgs using (property_id)
      where h.created_at >= pgs.since
    union all
    select 'dd_rate_waiting', r.id from public.rate_decisions r join pgs using (property_id)
      where r.status = 'waiting' and r.created_at >= pgs.since
    union all
    select 'dd_notice_waiting', t.id from public.tenancies t join pgs using (property_id)
      where t.notice_request_on is not null and coalesce(t.notice_requested_at, t.updated_at) >= pgs.since
    union all
    select 'dd_complaint_new', c.id from public.complaints c join pgs using (property_id)
      where c.status = 'open' and c.created_at >= pgs.since
  loop
    begin
      n := n + public.wa_alert_for(v.template, v.id);
    exception when others then
      raise warning 'wa missing alert not queued: %', sqlstate;
    end;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sending
-- ---------------------------------------------------------------------------

-- Before sending: drop what has been dealt with, end what the person lost access to, and hold
-- (not drop) what can't go now because of STOP, an unlinked phone or a paused PG.
create or replace function public.wa_tidy_alerts()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.wa_messages m
  set send_status = 'skipped', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear') and m.next_try_at <= now()
    and starts_with(m.dedupe_key, m.template || ':' || public.wa_event(m.template, m.about_id) || ':') is not true;
  update public.wa_messages m
  set send_status = 'failed', error = 'no_access', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear') and m.next_try_at <= now()
    and not exists (
      select 1 from public.wa_identities i cross join lateral public.wa_seats(i.user_id) s
      where i.id = m.identity_id and s.property_id = m.property_id);
  update public.wa_messages m
  set send_status = 'queued', next_try_at = now() + interval '15 minutes', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear') and m.next_try_at <= now()
    and not exists (
      select 1 from public.wa_identities i cross join lateral public.wa_seats(i.user_id) s
      where i.id = m.identity_id and s.property_id = m.property_id
        and i.wa_id is not null and i.alerts_on and s.enabled);
end;
$$;

-- p_open is a parameter so tests don't depend on the time of day.
create or replace function public.wa_claim_alerts_if(p_open boolean, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not p_open then
    return '[]'::jsonb;
  end if;
  perform public.wa_tidy_alerts();
  -- Approvals first, then oldest. A claim whose sender died is free again after 5 minutes.
  with due as (
    select id from public.wa_messages
    where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear') and next_try_at <= now()
    order by priority, created_at, seq limit least(greatest(coalesce(p_limit, 20), 1), 50)
    for update skip locked
  ), claimed as (
    update public.wa_messages m
    set send_status = 'reserved', attempts = least(m.attempts + 1, 30000), next_try_at = now() + interval '5 minutes',
        first_try_at = coalesce(m.first_try_at, now()), updated_at = now(),
        wa_id = i.wa_id   -- they may have changed phone
    from due, public.wa_identities i
    where m.id = due.id and i.id = m.identity_id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'attempt', attempts, 'to', wa_id, 'template', template, 'params', params)
    order by priority, created_at, seq), '[]'::jsonb)
  into v_out from claimed;
  return v_out;
end;
$$;

create or replace function public.wa_claim_alerts(p_key text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return public.wa_claim_alerts_if(public.wa_open_hours(now()), p_limit);
end;
$$;

-- p_result: sent | retry | stuck (trying again soon can't help) | unclear (no answer from Meta)
drop function public.wa_alert_result(text, uuid, text, boolean, text, boolean);
create function public.wa_alert_result(
  p_key text, p_id uuid, p_attempt integer, p_result text, p_wa_message_id text, p_error text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_result not in ('sent', 'retry', 'stuck', 'unclear') then
    raise exception 'Bad result' using errcode = '22023';
  end if;
  update public.wa_messages
  set send_status = case p_result when 'sent' then 'sent' when 'unclear' then 'unclear' else 'queued' end,
      wa_message_id = case when p_result = 'sent' then nullif(p_wa_message_id, '') end,
      stuck = p_result = 'stuck',
      error = case when p_result <> 'sent' then left(nullif(p_error, ''), 60) end,
      next_try_at = now() + case
        when p_result = 'stuck' then interval '1 day'
        when p_result = 'unclear' and attempts <= 3 then interval '10 minutes'
        else public.wa_alert_backoff(attempts) end,
      updated_at = now()
  where id = p_id and kind = 'alert' and send_status = 'reserved' and attempts = p_attempt
  returning send_status into v_status;
  if v_status is null then
    -- Meta's delivery update got here first: keep it, and note the id for later updates.
    update public.wa_messages set wa_message_id = nullif(p_wa_message_id, '')
    where id = p_id and kind = 'alert' and wa_message_id is null and p_result = 'sent' and attempts = p_attempt
    returning send_status into v_status;
  end if;
  return v_status;
end;
$$;

-- Meta's update for a message we sent, found by Meta's id or by our own (p_ref), which Meta
-- returns. Never moves backwards. A failed alert goes back in the queue.
drop function public.wa_status(text, text, text, text);
create function public.wa_status(
  p_key text, p_wa_message_id text, p_ref text, p_status text, p_error text, p_retry boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.wa_messages;
  v_ref uuid := case when p_ref ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_ref::uuid end;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_messages
  where direction = 'out' and (wa_message_id = p_wa_message_id or id = v_ref)
  order by (wa_message_id = p_wa_message_id) desc nulls last limit 1
  for update;
  if v.id is null then
    return false;
  end if;

  if (p_status = 'read' and v.send_status <> 'read')
     or (p_status = 'delivered' and v.send_status not in ('read', 'delivered'))
     or (p_status = 'sent' and v.send_status in ('reserved', 'unclear')) then
    update public.wa_messages
    set send_status = p_status, stuck = false, error = null, updated_at = now(),
        wa_message_id = coalesce(wa_message_id, nullif(p_wa_message_id, ''))
    where id = v.id;
    return true;
  end if;
  if p_status = 'failed' and v.send_status in ('reserved', 'unclear', 'sent') then
    update public.wa_messages
    set send_status = case when kind = 'alert' then 'queued' else 'failed' end,
        stuck = kind = 'alert' and not coalesce(p_retry, false),
        error = left(nullif(p_error, ''), 60), updated_at = now(),
        next_try_at = now() + case when coalesce(p_retry, false)
          then public.wa_alert_backoff(attempts) else interval '1 day' end
    where id = v.id;
    return true;
  end if;
  return false;
end;
$$;

-- Losing access also ends alerts still being worked on.
create or replace function public.wa_access_ended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.wa_messages m
  set send_status = 'failed', error = 'no_access', updated_at = now()
  from public.wa_identities i
  where i.user_id = old.user_id and m.identity_id = i.id and m.property_id = old.property_id
    and m.kind = 'alert' and m.send_status in ('queued', 'unclear');
  return null;
end;
$$;

-- The clean-up leaves alerts that are still being worked on.
create or replace function public.wa_purge_old_text()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.wa_messages
  set body = null, params = case when params is not null then '{}'::jsonb end
  where created_at < now() - interval '90 days'
    and (body is not null or params <> '{}'::jsonb)
    and (kind <> 'alert' or send_status not in ('queued', 'reserved', 'unclear'));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- The scheduler: alerts wake the app only in sending hours.
-- ---------------------------------------------------------------------------
create or replace function public.wa_tick_if(p_open boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  if p_open then
    perform public.wa_tidy_alerts();
  end if;
  if not exists (
       select 1 from public.wa_messages where work_status in ('waiting', 'working') and next_try_at <= now())
     and not (p_open and exists (
       select 1 from public.wa_messages
       where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear') and next_try_at <= now())) then
    return 'idle';
  end if;
  select max(decrypted_secret) filter (where name = 'wa_work_url'),
         max(decrypted_secret) filter (where name = 'wa_work_key')
  into v_url, v_key
  from vault.decrypted_secrets where name in ('wa_work_url', 'wa_work_key');
  if coalesce(v_url, '') !~ '^https?://' or length(coalesce(v_key, '')) < 32 then
    return 'off';
  end if;
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-wa-work-key', v_key),
    timeout_milliseconds := 10000);
  return 'called';
end;
$$;
create or replace function public.wa_tick()
returns text
language sql
security definer
set search_path = ''
as $$
  select public.wa_tick_if(public.wa_open_hours(now()));
$$;

-- ---------------------------------------------------------------------------
-- The home page: this person's alerts WhatsApp hasn't delivered, for things still waiting.
-- Amounts are left out for everyone. Held by STOP, or never linked: their choice, not a failure.
-- ---------------------------------------------------------------------------
create or replace function public.my_undelivered_alerts(p_property_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
       select 1 from public.properties p
       where p.id = p_property_id and p.id in (select public.auth_property_ids(p.org_id))) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'template', m.template, 'about_id', m.about_id, 'params', m.params - 'amount' - 'pg',
      'reason', case when m.error = '131026' then 'number' when m.send_status = 'sent' then 'phone' else 'trying' end
    ) order by m.priority, m.created_at)
    from public.wa_identities i
    join public.wa_messages m on m.identity_id = i.id
    cross join lateral public.wa_seats(i.user_id) s
    where i.user_id = auth.uid() and i.wa_id is not null and i.alerts_on
      and s.property_id = p_property_id and s.enabled and m.property_id = s.property_id
      and m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear', 'sent')
      -- Never tried: longer than a night, so the sender itself isn't running.
      and (m.stuck or m.first_try_at < now() - interval '1 hour'
           or (m.first_try_at is null and m.created_at < now() - interval '14 hours'))
      and starts_with(m.dedupe_key, m.template || ':' || public.wa_event(m.template, m.about_id) || ':')
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.wa_alerts_since() from public, anon, authenticated;
revoke execute on function public.wa_open_hours(timestamptz) from public, anon, authenticated;
revoke execute on function public.wa_alert_backoff(integer) from public, anon, authenticated;
revoke execute on function public.wa_event(text, uuid) from public, anon, authenticated;
revoke execute on function public.wa_queue_alert(uuid, uuid, public.membership_role, text, text, uuid, jsonb, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function public.wa_alert_for(text, uuid) from public, anon, authenticated;
revoke execute on function public.wa_find_missing_alerts() from public, anon, authenticated;
revoke execute on function public.wa_tidy_alerts() from public, anon, authenticated;
revoke execute on function public.wa_claim_alerts_if(boolean, integer) from public, anon, authenticated;
revoke execute on function public.wa_tick_if(boolean) from public, anon, authenticated;
revoke execute on function public.wa_alert_result(text, uuid, integer, text, text, text) from public;
revoke execute on function public.wa_status(text, text, text, text, text, boolean) from public;
revoke execute on function public.my_undelivered_alerts(uuid) from public, anon;
grant execute on function public.wa_alert_result(text, uuid, integer, text, text, text) to anon, authenticated;
grant execute on function public.wa_status(text, text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.my_undelivered_alerts(uuid) to authenticated;

select cron.schedule('wa-missing-alerts', '*/5 * * * *', 'select public.wa_find_missing_alerts()');
