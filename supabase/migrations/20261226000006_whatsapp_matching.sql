-- WhatsApp assistant, task 5: understanding messages. The matching itself is packages/assistant.
-- Spec: docs/specs/2026-12-26-wa-task-5-matching/spec.md

-- The names and rooms a claimed message may mention: the PG it was filed under, only while the
-- sender still has their place there and WhatsApp is on. No phone numbers, amounts or IDs.
create function public.wa_people(p_key text, p_message_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_property uuid;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select s.property_id into v_property
  from public.wa_messages m
  join public.wa_identities i on i.id = m.identity_id and i.wa_id = m.wa_id
  cross join lateral public.wa_seats(i.user_id) s
  where m.id = p_message_id and m.direction = 'in' and m.work_status = 'working'
    and s.property_id = m.property_id and s.enabled;

  return jsonb_build_object(
    -- Living in, on notice or joining. Someone changing rooms is listed once, where they are now.
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.tenancy_id, 'name', p.name, 'room', p.room) order by p.room, p.name)
      from (
        select distinct on (x.tenancy_id) x.tenancy_id, x.name, r.name as room
        from public.bed_status b
        join public.rooms r on r.id = b.room_id
        cross join lateral (values (b.tenancy_id, b.tenant_name, 1), (b.next_tenancy_id, b.next_tenant_name, 2))
          as x(tenancy_id, name, ord)
        where b.property_id = v_property and x.tenancy_id is not null
        order by x.tenancy_id, x.ord
      ) p), '[]'::jsonb),
    'rooms', coalesce((
      select jsonb_agg(r.name order by r.name) from public.rooms r where r.property_id = v_property), '[]'::jsonb),
    'warden', (
      select pr.full_name from public.wa_pg_access a join public.profiles pr on pr.id = a.user_id
      where a.property_id = v_property and a.role = 'warden'));
end;
$$;

-- Also saves what the message was understood as; empty means not understood.
drop function public.wa_inbound_done(text, uuid, integer, boolean, text, boolean);
create function public.wa_inbound_done(
  p_key text, p_id uuid, p_attempt integer, p_ok boolean, p_error text, p_retry boolean, p_matched_as text default null)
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
      matched_as = nullif(p_matched_as, ''),
      next_try_at = now() + public.wa_backoff(attempts), updated_at = now()
  where id = p_id and work_status = 'working' and attempts = p_attempt
  returning work_status into v_status;
  return v_status;   -- null: no longer this worker's
end;
$$;

revoke execute on function public.wa_people(text, uuid) from public;
revoke execute on function public.wa_inbound_done(text, uuid, integer, boolean, text, boolean, text) from public;
grant execute on function public.wa_people(text, uuid) to anon, authenticated;
grant execute on function public.wa_inbound_done(text, uuid, integer, boolean, text, boolean, text) to anon, authenticated;
