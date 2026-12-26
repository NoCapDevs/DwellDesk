-- WhatsApp assistant, task 8: the Confirm step.
-- Spec: docs/specs/2026-12-26-wa-task-8-confirm/spec.md

alter table public.wa_pending_actions
  -- The typed message that asked, and the tap that saved or cancelled it.
  add column asked_by uuid not null unique references public.wa_messages (id),
  add column closed_by uuid references public.wa_messages (id),
  add column cancelled_at timestamptz,
  add column result jsonb,
  add constraint wa_pending_actions_closed_check check (
    not (done_at is not null and cancelled_at is not null)
    and (closed_by is not null) = (done_at is not null or cancelled_at is not null)
    and (result is not null) = (done_at is not null));

-- ---------------------------------------------------------------------------
-- The audit log says where something was done. Only wa_run_action sets this, for one action.
-- ---------------------------------------------------------------------------
create or replace function public.write_audit(
  p_org_id uuid, p_action text, p_entity text, p_entity_id uuid, p_details jsonb default '{}'::jsonb
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (org_id, actor_id, action, entity, entity_id, details, channel)
  values (p_org_id, auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb),
          coalesce(nullif(current_setting('dwelldesk.channel', true), ''), 'web'))
$$;

-- ---------------------------------------------------------------------------
-- Who sent a message that is being worked on, and their place at its PG now.
-- ---------------------------------------------------------------------------
create function public.wa_sender(p_message_id uuid)
returns table (user_id uuid, org_id uuid, property_id uuid, role public.membership_role, pg_name text, sent_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.user_id, s.org_id, s.property_id, s.role, s.pg_name, m.created_at
  from public.wa_messages m
  join public.wa_identities i on i.id = m.identity_id and i.wa_id = m.wa_id
  cross join lateral public.wa_seats(i.user_id) s
  where m.id = p_message_id and m.direction = 'in' and m.work_status = 'working'
    and s.property_id = m.property_id and s.enabled;
$$;

-- ---------------------------------------------------------------------------
-- Ask: keep what was understood and return what the question says. Null: they lost their place.
-- Safe to repeat: one question per message.
-- ---------------------------------------------------------------------------
create function public.wa_ask_action(p_key text, p_message_id uuid, p_action text, p_details jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max    constant bigint := 10000000;   -- ₹1,00,000
  v        record;
  v_id     uuid;
  v_amount bigint;
  v_person record;
  v_day    date;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null then
    return null;
  end if;
  if p_action is distinct from 'record_cash' then
    raise exception 'Unknown action' using errcode = '22023';
  end if;

  v_amount := (p_details ->> 'amount')::bigint;
  if v_amount is null or v_amount <= 0 or v_amount % 100 <> 0 then
    raise exception 'Bad amount' using errcode = '22023';
  end if;
  if v_amount > c_max then
    return jsonb_build_object('status', 'too_much', 'max', c_max);
  end if;
  -- Living in, on notice or joining here. Someone changing rooms: where they are now.
  select x.tenancy_id, r.name as room into v_person
  from public.bed_status b
  join public.rooms r on r.id = b.room_id
  cross join lateral (values (b.tenancy_id, 1), (b.next_tenancy_id, 2)) as x(tenancy_id, ord)
  where b.property_id = v.property_id and x.tenancy_id = (p_details ->> 'tenancy_id')::uuid
  order by x.ord limit 1;
  if v_person.tenancy_id is null then
    return jsonb_build_object('status', 'gone');
  end if;

  v_day := (v.sent_at at time zone 'Asia/Kolkata')::date;
  insert into public.wa_pending_actions as a (org_id, property_id, user_id, action, details, expires_at, asked_by)
  values (v.org_id, v.property_id, v.user_id, p_action, jsonb_build_object(
            'tenancy_id', v_person.tenancy_id, 'amount', v_amount, 'paid_on', v_day),
          now() + interval '15 minutes', p_message_id)
  on conflict (asked_by) do update set expires_at = excluded.expires_at
  returning a.id into v_id;
  return jsonb_build_object('status', 'asked', 'id', v_id, 'action', p_action,
    'name', public.wa_resident_name(v_person.tenancy_id), 'room', v_person.room, 'amount', v_amount,
    'repeated', exists (
      select 1 from public.payments p
      where p.tenancy_id = v_person.tenancy_id and p.method = 'cash' and p.amount = v_amount
        and p.paid_on = v_day and p.status <> 'rejected'));
end;
$$;

-- ---------------------------------------------------------------------------
-- A tap on Confirm or Cancel. The action runs once, with the sender's own access and the same
-- function as the web, and is marked done in the same transaction.
-- ---------------------------------------------------------------------------
create function public.wa_run_action(p_key text, p_message_id uuid, p_action_id uuid, p_confirm boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        record;
  a        public.wa_pending_actions;
  v_status text;
  v_id     uuid;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub    text := current_setting('request.jwt.claim.sub', true);
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null then
    return null;
  end if;
  -- The lock makes a second tap at the same moment wait, then see it is done.
  select * into a from public.wa_pending_actions
  where id = p_action_id and user_id = v.user_id and property_id = v.property_id
  for update;
  if a.id is null then
    return jsonb_build_object('status', 'stale');
  end if;

  if a.done_at is not null then
    -- The same tap again: we stopped before replying.
    v_status := case when a.closed_by = p_message_id then 'saved' else 'already_saved' end;
  elsif a.cancelled_at is not null then
    v_status := case when a.closed_by = p_message_id or not p_confirm then 'cancelled' else 'was_cancelled' end;
  elsif v.sent_at >= a.expires_at then
    v_status := 'expired';
  elsif not p_confirm then
    update public.wa_pending_actions set cancelled_at = now(), closed_by = p_message_id where id = a.id;
    v_status := 'cancelled';
  else
    begin
      -- Undone by the rollback if the web's rules refuse it.
      perform set_config('request.jwt.claims',
                jsonb_build_object('sub', v.user_id, 'role', 'authenticated')::text, true),
              set_config('request.jwt.claim.sub', '', true),
              set_config('dwelldesk.channel', 'whatsapp', true);
      case a.action
        when 'record_cash' then
          v_id := public.record_payment((a.details ->> 'tenancy_id')::uuid, (a.details ->> 'amount')::bigint,
                                        'cash', null, (a.details ->> 'paid_on')::date);
          a.result := jsonb_build_object('payment_id', v_id,
            'waiting', (select p.status = 'pending' from public.payments p where p.id = v_id));
      end case;
      perform set_config('request.jwt.claims', coalesce(v_claims, ''), true),
              set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true),
              set_config('dwelldesk.channel', '', true);
    exception when sqlstate '22023' or sqlstate 'P0002' or sqlstate '42501' then
      return jsonb_build_object('status', 'refused', 'reason', sqlerrm);
    end;
    update public.wa_pending_actions set done_at = now(), closed_by = p_message_id, result = a.result
    where id = a.id returning * into a;
    v_status := 'saved';
  end if;

  return jsonb_build_object('status', v_status, 'action', a.action, 'at', a.done_at)
    || case when v_status in ('saved', 'already_saved') then jsonb_build_object(
         'name', public.wa_resident_name((a.details ->> 'tenancy_id')::uuid),
         'amount', (a.details ->> 'amount')::bigint, 'waiting', a.result -> 'waiting')
       else '{}'::jsonb end;
end;
$$;

-- Is a question of theirs still open? For someone who types "yes" instead of tapping.
create function public.wa_waiting(p_key text, p_message_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return exists (
    select 1 from public.wa_sender(p_message_id) v
    join public.wa_pending_actions a on a.user_id = v.user_id and a.property_id = v.property_id
    where a.done_at is null and a.cancelled_at is null and a.expires_at > v.sent_at);
end;
$$;

-- ---------------------------------------------------------------------------
-- After 90 days: message text, as before, and questions. The audit log is the lasting record.
-- ---------------------------------------------------------------------------
create or replace function public.wa_purge_old_text()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.wa_pending_actions where created_at < now() - interval '90 days';
  update public.wa_messages
  set body = null, params = case when params is not null then '{}'::jsonb end
  where created_at < now() - interval '90 days'
    and (body is not null or params <> '{}'::jsonb)
    and (kind <> 'alert' or send_status not in ('queued', 'reserved', 'unclear'));
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.wa_sender(uuid) from public, anon, authenticated;
revoke execute on function public.wa_ask_action(text, uuid, text, jsonb) from public;
revoke execute on function public.wa_run_action(text, uuid, uuid, boolean) from public;
revoke execute on function public.wa_waiting(text, uuid) from public;
grant execute on function public.wa_ask_action(text, uuid, text, jsonb) to anon, authenticated;
grant execute on function public.wa_run_action(text, uuid, uuid, boolean) to anon, authenticated;
grant execute on function public.wa_waiting(text, uuid) to anon, authenticated;
