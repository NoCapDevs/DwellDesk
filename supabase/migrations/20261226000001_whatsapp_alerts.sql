-- WhatsApp as a normal paid API: no monthly caps, template alerts to staff, delivery statuses.
-- Spec: docs/specs/2026-12-26-whatsapp-paid-alerts/spec.md

alter table public.wa_identities add column alerts_on boolean not null default true;
grant select (alerts_on) on public.wa_identities to authenticated;

-- ---------------------------------------------------------------------------
-- wa_messages doubles as the outbox for alerts.
-- ---------------------------------------------------------------------------
alter table public.wa_messages
  add column template     text check (template ~ '^[a-z0-9_]{1,60}$'),
  add column params       jsonb,
  add column attempts     smallint not null default 0,
  add column next_try_at  timestamptz,
  add column error        text check (length(error) <= 60),
  add column updated_at   timestamptz not null default now();

alter table public.wa_messages
  drop constraint wa_messages_kind_check,
  drop constraint wa_messages_send_status_check;
do $$
declare c text;
begin
  -- The unnamed "out means reply" check from week 1.
  select conname into strict c from pg_constraint
  where conrelid = 'public.wa_messages'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%direction = ''in''%' and pg_get_constraintdef(oid) like '%reply%';
  execute format('alter table public.wa_messages drop constraint %I', c);
end $$;
alter table public.wa_messages
  add constraint wa_messages_kind_check
    check (kind in ('text', 'button', 'other', 'link', 'link_failed', 'reply', 'alert')),
  add constraint wa_messages_out_kind_check check ((direction = 'out') = (kind in ('reply', 'alert'))),
  add constraint wa_messages_send_status_check
    check (send_status in ('queued', 'reserved', 'sent', 'delivered', 'read', 'failed')),
  add constraint wa_messages_alert_check
    check ((kind = 'alert') = (template is not null and params is not null and identity_id is not null));
create index wa_messages_outbox_idx on public.wa_messages (next_try_at)
  where kind = 'alert' and send_status in ('queued', 'reserved');

create or replace function public.my_wa_links(p_property_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_prop public.properties;
  v_role public.membership_role;
begin
  select * into v_prop from public.properties where id = p_property_id;
  if v_prop.id is null or v_prop.id not in (select public.auth_property_ids(v_prop.org_id)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  select m.role into v_role from public.memberships m
  where m.org_id = v_prop.org_id and m.user_id = auth.uid() and m.status = 'active';

  return jsonb_build_object(
    'enabled', coalesce((select s.whatsapp_assistant from public.property_settings s where s.property_id = v_prop.id), false),
    'role', v_role,
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'role', i.role,
        'mine', i.user_id = auth.uid(),
        'status', i.status,
        'number_end', case when i.wa_id is null then null else right(i.wa_id, 3) end,
        'expires_at', i.code_expires_at,
        'linked_at', i.linked_at,
        'alerts_on', i.alerts_on
      ) order by i.role, i.created_at)
      from public.wa_identities i
      where i.property_id = v_prop.id and i.status in ('pending', 'active')
        and (i.user_id = auth.uid() or v_role = 'owner')
        and (i.status = 'active' or (i.user_id = auth.uid() and i.code_expires_at > now()))
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Replies: the monthly caps go. Kept: Meta's 24-hour window, and one reply a day to an
-- unknown number so strangers can't run up the bill.
-- ---------------------------------------------------------------------------
create or replace function public.wa_reserve_reply(p_key text, p_wa_id text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    public.wa_identities;
  v_known boolean;
  v_msg   uuid;
  v_last  uuid;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_body is null or length(p_body) not between 1 and 4096 then
    raise exception 'Bad reply' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('wa_reserve_reply:' || p_wa_id));

  select id into v_last from public.wa_messages
  where wa_id = p_wa_id and direction = 'in' and created_at > now() - interval '24 hours'
  order by created_at desc limit 1;
  if v_last is null then
    return jsonb_build_object('ok', false, 'reason', 'window_closed');
  end if;

  select * into v_id from public.wa_identities where wa_id = p_wa_id and status = 'active';
  v_known := v_id.id is not null and exists (
    select 1 from public.memberships m
    where m.org_id = v_id.org_id and m.user_id = v_id.user_id and m.status = 'active' and m.role = v_id.role);

  if not v_known and exists (
       select 1 from public.wa_messages
       where direction = 'out' and send_status <> 'failed' and wa_id = p_wa_id
         and property_id is null and created_at > now() - interval '24 hours') then
    return jsonb_build_object('ok', false, 'reason', 'daily_limit');
  end if;

  insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, kind, body, reply_to, send_status)
  values ('out', p_wa_id,
          case when v_known then v_id.org_id end, case when v_known then v_id.property_id end,
          case when v_known then v_id.id end, 'reply',
          case when v_known then p_body end, v_last, 'reserved')
  returning id into v_msg;
  return jsonb_build_object('ok', true, 'id', v_msg);
end;
$$;
drop function public.wa_month_start();

-- STOP / START from a linked number.
create or replace function public.wa_set_alerts(p_key text, p_wa_id text, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.wa_identities set alerts_on = p_on where wa_id = p_wa_id and status = 'active';
  return found;
end;
$$;

-- Meta's delivery status for a message we sent. Only ever moves forward.
create or replace function public.wa_status(p_key text, p_wa_message_id text, p_status text, p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_status not in ('sent', 'delivered', 'read', 'failed') then
    return false;
  end if;
  update public.wa_messages
  set send_status = p_status, error = case when p_status = 'failed' then left(nullif(p_error, ''), 60) end,
      updated_at = now()
  where wa_message_id = p_wa_message_id and direction = 'out'
    and case p_status
          when 'read' then send_status in ('sent', 'delivered')
          when 'sent' then false            -- already recorded when we sent it
          else send_status = 'sent'
        end;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- Alerts out: claim, then record what happened.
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
  -- Too old to be news, or the person lost access, unlinked or said STOP since.
  update public.wa_messages m
  set send_status = 'failed', updated_at = now(),
      error = case when m.created_at < now() - interval '24 hours' then 'expired'
                   when m.attempts >= 3 then 'gave_up' else 'no_access' end
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved') and m.next_try_at <= now()
    and (m.created_at < now() - interval '24 hours' or m.attempts >= 3 or not exists (
      select 1 from public.wa_identities i
      where i.id = m.identity_id and i.status = 'active' and i.alerts_on
        and public.wa_has_access(i.user_id, i.org_id, i.property_id, i.role)));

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
  set send_status = case when p_sent then 'sent' when p_retry and attempts < 3 then 'queued' else 'failed' end,
      wa_message_id = case when p_sent then nullif(p_wa_message_id, '') end,
      error = case when not p_sent then left(nullif(p_error, ''), 60) end,
      next_try_at = now(), updated_at = now()
  where id = p_id and kind = 'alert' and send_status = 'reserved'
  returning send_status into v_status;
  if v_status is null then
    raise exception 'Alert not found' using errcode = 'P0002';
  end if;
  return v_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Queueing. Internal: only the triggers below call it. Amounts are paise and go to owners only.
-- ---------------------------------------------------------------------------
create or replace function public.wa_queue_alert(
  p_org_id uuid, p_property_id uuid, p_role public.membership_role, p_template text, p_params jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.wa_messages
    (direction, wa_id, org_id, property_id, identity_id, kind, template, params, send_status, next_try_at)
  select 'out', i.wa_id, i.org_id, i.property_id, i.id, 'alert', p_template,
         p_params || jsonb_build_object('pg', (select name from public.properties where id = p_property_id)),
         'queued', now()
  from public.wa_identities i
  where i.org_id = p_org_id and i.property_id = p_property_id and i.role = p_role
    and i.status = 'active' and i.alerts_on
    and i.user_id is distinct from auth.uid()   -- not to the person who did it
    and public.wa_has_access(i.user_id, i.org_id, i.property_id, i.role);
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.wa_resident_name(p_tenancy_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.full_name from public.tenancies y join public.tenants t on t.id = y.tenant_id where y.id = p_tenancy_id;
$$;

create or replace function public.wa_alert_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_params jsonb;
begin
  case tg_table_name
    when 'payments' then
      perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_payment_waiting',
        jsonb_build_object('name', public.wa_resident_name(new.tenancy_id), 'amount', new.amount));
    when 'cash_handovers' then
      select jsonb_build_object('count', count(*), 'amount', coalesce(sum(p.amount), 0)) into v_params
      from public.payments p where p.handover_id = new.id;
      perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_cash_handover', v_params);
    when 'rate_decisions' then
      perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_rate_waiting',
        jsonb_build_object('name', public.wa_resident_name(new.tenancy_id), 'amount', new.offered_rent));
    when 'tenancies' then
      perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_notice_waiting',
        jsonb_build_object('name', public.wa_resident_name(new.id), 'date', new.notice_request_on));
    when 'complaints' then
      v_params := jsonb_build_object('name', public.wa_resident_name(new.tenancy_id), 'category', new.category);
      if new.raised_by_role <> 'warden'
         and public.wa_queue_alert(new.org_id, new.property_id, 'warden', 'dd_complaint_new', v_params) = 0 then
        perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_complaint_new', v_params);
      end if;
  end case;
  return null;
exception when others then
  -- An alert must never stop a payment, notice or complaint from being saved.
  raise warning 'wa alert not queued: %', sqlstate;
  return null;
end;
$$;

create trigger payments_wa_alert after insert on public.payments
  for each row when (new.status = 'pending' and new.handover_id is null)
  execute function public.wa_alert_trigger();
-- At commit, once the handover's payments are in.
create constraint trigger cash_handovers_wa_alert after insert on public.cash_handovers
  deferrable initially deferred for each row execute function public.wa_alert_trigger();
create trigger rate_decisions_wa_alert after insert on public.rate_decisions
  for each row when (new.status = 'waiting') execute function public.wa_alert_trigger();
create trigger tenancies_wa_alert after update of notice_request_on on public.tenancies
  for each row when (new.notice_request_on is not null and new.notice_request_on is distinct from old.notice_request_on)
  execute function public.wa_alert_trigger();
create trigger complaints_wa_alert after insert on public.complaints
  for each row execute function public.wa_alert_trigger();

revoke execute on function public.wa_queue_alert(uuid, uuid, public.membership_role, text, jsonb) from public, anon, authenticated;
revoke execute on function public.wa_resident_name(uuid) from public, anon, authenticated;
revoke execute on function public.wa_alert_trigger() from public, anon, authenticated;
revoke execute on function public.wa_set_alerts(text, text, boolean) from public;
revoke execute on function public.wa_status(text, text, text, text) from public;
revoke execute on function public.wa_claim_alerts(text, integer) from public;
revoke execute on function public.wa_alert_result(text, uuid, text, boolean, text, boolean) from public;
grant execute on function public.wa_set_alerts(text, text, boolean) to anon, authenticated;
grant execute on function public.wa_status(text, text, text, text) to anon, authenticated;
grant execute on function public.wa_claim_alerts(text, integer) to anon, authenticated;
grant execute on function public.wa_alert_result(text, uuid, text, boolean, text, boolean) to anon, authenticated;
