-- WhatsApp assistant, task 2: save before answering Meta, a queue in wa_messages, and a
-- one-minute scheduler that wakes the web app only when something is due.
-- Spec: docs/specs/2026-12-26-wa-task-2-queue/spec.md

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

alter table public.wa_messages
  add column seq bigint generated always as identity,   -- order received, also inside one delivery
  add column work_status text check (work_status in ('waiting', 'working', 'done', 'failed')),
  add column outcome jsonb,                              -- what wa_inbound decided
  add constraint wa_messages_work_check check (work_status is null or direction = 'in');
create index wa_messages_work_idx on public.wa_messages (wa_id, seq) where work_status in ('waiting', 'working');

-- ---------------------------------------------------------------------------
-- Receive: one call saves a whole delivery, or none of it (and Meta sends it again).
-- ---------------------------------------------------------------------------
create or replace function public.wa_receive(p_key text, p_messages jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_result jsonb;
  n integer := 0;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_messages is null or jsonb_typeof(p_messages) <> 'array' or jsonb_array_length(p_messages) > 1000 then
    raise exception 'Bad messages' using errcode = '22023';
  end if;
  -- By phone, then as sent: two deliveries at once then take the phone locks in the same order.
  for m in
    select x ->> 'from' as wa_id, x ->> 'id' as id, x ->> 'kind' as kind, x ->> 'body' as body
    from jsonb_array_elements(p_messages) with ordinality e(x, ord)
    order by x ->> 'from', ord
  loop
    -- One unreadable message must not make Meta resend the others for days.
    continue when coalesce(m.wa_id, '') !~ '^[1-9][0-9]{7,14}$'
      or length(coalesce(m.id, '')) not between 1 and 200
      or coalesce(m.kind, '') not in ('text', 'button', 'other');
    v_result := public.wa_inbound(p_key, m.wa_id, m.id, m.kind, coalesce(m.body, ''));
    continue when v_result ->> 'result' = 'duplicate';
    update public.wa_messages
    set work_status = 'waiting', outcome = v_result, next_try_at = now()
    where wa_message_id = m.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Only wa_receive calls this now, so nothing can be saved without being queued.
revoke execute on function public.wa_inbound(text, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Work: claim, then say what happened. Four tries: at once, then after 1, 5 and 30 minutes.
-- ---------------------------------------------------------------------------
create or replace function public.wa_backoff(p_attempts integer)
returns interval
language sql
immutable
set search_path = ''
as $$
  select (array[1, 5, 30])[least(greatest(p_attempts, 1), 3)] * interval '1 minute';
$$;

create or replace function public.wa_claim_inbound(p_key text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.wa_messages
  set work_status = 'failed', updated_at = now(),
      error = case when created_at < now() - interval '24 hours' then 'expired' else 'gave_up' end
  where work_status in ('waiting', 'working') and next_try_at <= now()
    and (created_at < now() - interval '24 hours' or attempts >= 4);

  -- One message per phone, the oldest. A worker that dies loses its claim after 2 minutes.
  with due as (
    select m.id from public.wa_messages m
    where m.work_status in ('waiting', 'working') and m.next_try_at <= now()
      and not exists (
        select 1 from public.wa_messages o
        where o.wa_id = m.wa_id and o.seq < m.seq and o.work_status in ('waiting', 'working'))
    order by m.seq limit least(greatest(coalesce(p_limit, 10), 1), 50)
    for update skip locked
  ), claimed as (
    update public.wa_messages m
    set work_status = 'working', attempts = m.attempts + 1, next_try_at = now() + interval '2 minutes', updated_at = now()
    from due where m.id = due.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'attempt', c.attempts, 'from', c.wa_id, 'kind', c.kind, 'body', c.body,
    -- Access is checked again: it may have ended while the message waited.
    'outcome', case when c.outcome ->> 'result' in ('known', 'paused') and not exists (
        select 1 from public.wa_identities i
        cross join lateral public.wa_seats(i.user_id) s
        where i.id = c.identity_id and i.wa_id = c.wa_id and s.property_id = c.property_id)
      then '{"result": "unknown"}'::jsonb else c.outcome end
  ) order by c.seq), '[]'::jsonb)
  into v_out from claimed c;
  return v_out;
end;
$$;

-- p_attempt stops a worker that lost its claim from overwriting the one that took over.
create or replace function public.wa_inbound_done(
  p_key text, p_id uuid, p_attempt integer, p_ok boolean, p_error text, p_retry boolean)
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
  update public.wa_messages
  set work_status = case when p_ok then 'done' when p_retry and attempts < 4 then 'waiting' else 'failed' end,
      error = case when not p_ok then left(nullif(p_error, ''), 60) end,
      next_try_at = now() + public.wa_backoff(attempts), updated_at = now()
  where id = p_id and work_status = 'working' and attempts = p_attempt
  returning work_status into v_status;
  return v_status;   -- null: no longer this worker's
end;
$$;

-- ---------------------------------------------------------------------------
-- One reply per message. Reasons: window_closed | daily_limit | already_sent
--   | unsure (an earlier try may have gone out, so it isn't sent again)
-- ---------------------------------------------------------------------------
drop function public.wa_reserve_reply(text, text, text);
create function public.wa_reserve_reply(p_key text, p_message_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_in    public.wa_messages;
  v_old   public.wa_messages;
  v_id    public.wa_identities;
  v_seat  record;
  v_msg   uuid;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_body is null or length(p_body) not between 1 and 4096 then
    raise exception 'Bad reply' using errcode = '22023';
  end if;
  select * into v_in from public.wa_messages where id = p_message_id and direction = 'in';
  if v_in.id is null then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('wa_reserve_reply:' || v_in.wa_id));

  select * into v_old from public.wa_messages where dedupe_key = 'reply:' || v_in.id;
  if v_old.send_status = 'reserved' then
    return jsonb_build_object('ok', false, 'reason', 'unsure');
  elsif v_old.send_status <> 'failed' then
    return jsonb_build_object('ok', false, 'reason', 'already_sent');
  end if;

  if not exists (select 1 from public.wa_messages
                 where wa_id = v_in.wa_id and direction = 'in' and created_at > now() - interval '24 hours') then
    return jsonb_build_object('ok', false, 'reason', 'window_closed');
  end if;

  select * into v_id from public.wa_identities where wa_id = v_in.wa_id;
  select s.* into v_seat from public.wa_seats(v_id.user_id) s
  order by coalesce(s.property_id = v_in.property_id, false) desc, s.enabled desc, s.is_current desc, s.property_id
  limit 1;

  if v_seat.property_id is null and exists (
       select 1 from public.wa_messages
       where direction = 'out' and send_status <> 'failed' and wa_id = v_in.wa_id
         and property_id is null and created_at > now() - interval '24 hours') then
    return jsonb_build_object('ok', false, 'reason', 'daily_limit');
  end if;

  insert into public.wa_messages as m
    (direction, wa_id, org_id, property_id, identity_id, kind, body, reply_to, send_status, dedupe_key)
  values ('out', v_in.wa_id, v_seat.org_id, v_seat.property_id,
          case when v_seat.property_id is not null then v_id.id end, 'reply',
          case when v_seat.property_id is not null then p_body end, v_in.id, 'reserved', 'reply:' || v_in.id)
  on conflict (dedupe_key) do update
    set send_status = 'reserved', body = excluded.body, org_id = excluded.org_id, property_id = excluded.property_id,
        identity_id = excluded.identity_id, updated_at = now()
  returning m.id into v_msg;
  return jsonb_build_object('ok', true, 'id', v_msg);
end;
$$;

-- ---------------------------------------------------------------------------
-- Alerts: the same four tries, so an outage of a few minutes loses none.
-- ---------------------------------------------------------------------------
create or replace function public.wa_claim_alerts(p_key text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- Too old to be news, or the person lost access, changed phone or said STOP since.
  update public.wa_messages m
  set send_status = 'failed', updated_at = now(),
      error = case when m.created_at < now() - interval '24 hours' then 'expired'
                   when m.attempts >= 4 then 'gave_up' else 'no_access' end
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved') and m.next_try_at <= now()
    and (m.created_at < now() - interval '24 hours' or m.attempts >= 4 or not exists (
      select 1 from public.wa_identities i
      cross join lateral public.wa_seats(i.user_id) s
      where i.id = m.identity_id and i.wa_id = m.wa_id and i.alerts_on
        and s.property_id = m.property_id and s.enabled));

  -- A claim whose sender died is free again after 5 minutes (next_try_at).
  with due as (
    select id from public.wa_messages
    where kind = 'alert' and send_status in ('queued', 'reserved') and next_try_at <= now()
    order by created_at limit least(greatest(coalesce(p_limit, 20), 1), 50)
    for update skip locked
  ), claimed as (
    update public.wa_messages m
    set send_status = 'reserved', attempts = m.attempts + 1, next_try_at = now() + interval '5 minutes', updated_at = now()
    from due where m.id = due.id
    returning m.id, m.wa_id, m.template, m.params, m.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'to', wa_id, 'template', template, 'params', params) order by created_at), '[]'::jsonb)
  into v_out from claimed;
  return v_out;
end;
$$;

create or replace function public.wa_alert_result(
  p_key text, p_id uuid, p_wa_message_id text, p_sent boolean, p_error text, p_retry boolean)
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
  update public.wa_messages
  set send_status = case when p_sent then 'sent' when p_retry and attempts < 4 then 'queued' else 'failed' end,
      wa_message_id = case when p_sent then nullif(p_wa_message_id, '') end,
      error = case when not p_sent then left(nullif(p_error, ''), 60) end,
      next_try_at = now() + public.wa_backoff(attempts), updated_at = now()
  where id = p_id and kind = 'alert' and send_status = 'reserved'
  returning send_status into v_status;
  if v_status is null then
    raise exception 'Alert not found' using errcode = 'P0002';
  end if;
  return v_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- The scheduler. Vault: wa_work_url (the web app's /api/wa/work) and wa_work_key.
-- The call carries no data; without both secrets nothing is called.
-- ---------------------------------------------------------------------------
create or replace function public.wa_tick()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  if not exists (
       select 1 from public.wa_messages where work_status in ('waiting', 'working') and next_try_at <= now())
     and not exists (
       select 1 from public.wa_messages
       where kind = 'alert' and send_status in ('queued', 'reserved') and next_try_at <= now()) then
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

revoke execute on function public.wa_backoff(integer) from public, anon, authenticated;
revoke execute on function public.wa_tick() from public, anon, authenticated;
revoke execute on function public.wa_receive(text, jsonb) from public;
revoke execute on function public.wa_claim_inbound(text, integer) from public;
revoke execute on function public.wa_inbound_done(text, uuid, integer, boolean, text, boolean) from public;
revoke execute on function public.wa_reserve_reply(text, uuid, text) from public;
grant execute on function public.wa_receive(text, jsonb) to anon, authenticated;
grant execute on function public.wa_claim_inbound(text, integer) to anon, authenticated;
grant execute on function public.wa_inbound_done(text, uuid, integer, boolean, text, boolean) to anon, authenticated;
grant execute on function public.wa_reserve_reply(text, uuid, text) to anon, authenticated;

-- Times are UTC: 22:00 is 3:30 am in India.
select cron.schedule('wa-tick', '* * * * *', 'select public.wa_tick()');
select cron.schedule('wa-purge-old-text', '0 22 * * *', 'select public.wa_purge_old_text()');
select cron.schedule('cron-history', '10 22 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
