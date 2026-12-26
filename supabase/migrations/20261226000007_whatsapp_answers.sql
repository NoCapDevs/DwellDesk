-- WhatsApp assistant, task 6: the six answers; and wardens see what each resident owes.
-- Spec: docs/specs/2026-12-26-wa-task-6-answers/spec.md

-- ---------------------------------------------------------------------------
-- Rent owed, one row per resident who owes. The same sums as tenancy_balances, which only an
-- owner can read. Not callable by the app.
-- ---------------------------------------------------------------------------
create function public.rent_owed(p_property_id uuid)
returns table (tenancy_id uuid, name text, room text, bed text, due bigint, oldest_due date, overdue bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with bills as (
    select i.tenancy_id,
           min(i.due_date) filter (where i.outstanding > 0) as oldest_due,
           coalesce(sum(i.outstanding) filter (where i.due_date < public.today_ist()), 0)::bigint as overdue
    from public.invoice_balances i where i.property_id = p_property_id group by i.tenancy_id
  ), owed as (
    select t.id, t.tenant_id,
      coalesce((select sum(l.amount) from public.invoice_lines l where l.tenancy_id = t.id), 0)
      - coalesce((select sum(p.amount) from public.payments p where p.tenancy_id = t.id and p.status = 'confirmed'), 0) as due
    from public.tenancies t where t.property_id = p_property_id and t.status <> 'cancelled'
  )
  select o.id, n.full_name, b.room, b.label, o.due::bigint, bills.oldest_due, coalesce(bills.overdue, 0)
  from owed o
  join public.tenants n on n.id = o.tenant_id
  left join bills on bills.tenancy_id = o.id
  left join lateral (
    select r.name as room, s.label from public.bed_status s join public.rooms r on r.id = s.room_id
    where s.property_id = p_property_id and o.id in (s.tenancy_id, s.next_tenancy_id)
    order by (s.tenancy_id = o.id) desc nulls last limit 1
  ) b on true
  where o.due > 0
  order by o.due desc, b.room, n.full_name;
$$;

-- For the warden's pages: who owes and how much, never a total.
create function public.staff_rent_owed(p_property_id uuid)
returns table (tenancy_id uuid, name text, room text, bed text, due bigint, oldest_due date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.properties p
                 where p.id = p_property_id and p.id in (select public.auth_property_ids(p.org_id))) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  return query select o.tenancy_id, o.name, o.room, o.bed, o.due, o.oldest_due from public.rent_owed(p_property_id) o;
end;
$$;

-- ---------------------------------------------------------------------------
-- The figures for one answer, for the PG the claimed message was filed under. Null when the
-- sender no longer has their place there. A warden's result never has a total in it.
-- ---------------------------------------------------------------------------
create function public.wa_answer(p_key text, p_message_id uuid, p_item text, p_tenancy_id uuid, p_room text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_max   constant integer := 10;
  v       record;
  v_owner boolean;
  v_today date := public.today_ist();
  v_out   jsonb;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select s.property_id, s.role, s.pg_name, i.user_id into v
  from public.wa_messages m
  join public.wa_identities i on i.id = m.identity_id and i.wa_id = m.wa_id
  cross join lateral public.wa_seats(i.user_id) s
  where m.id = p_message_id and m.direction = 'in' and m.work_status = 'working'
    and s.property_id = m.property_id and s.enabled;
  if v.property_id is null then
    return null;
  end if;
  v_owner := v.role = 'owner';

  case p_item
  when 'today' then
    select jsonb_build_object(
      'beds', count(*), 'filled', count(*) filter (where b.status in ('occupied', 'on_notice')))
      || case when v_owner then '{}'::jsonb else jsonb_build_object(
        'joining', count(*) filter (where b.status = 'reserved' and b.joining_on <= v_today + 7),
        'leaving', count(*) filter (where b.status = 'on_notice' and b.leaving_on <= v_today + 7)) end
    into v_out from public.bed_status b where b.property_id = v.property_id;
    v_out := v_out || (
      select jsonb_build_object('complaints', count(*),
        'old_complaints', count(*) filter (where c.created_at < now() - interval '48 hours'))
      from public.complaints c where c.property_id = v.property_id and c.status <> 'fixed');
    if v_owner then
      v_out := v_out || jsonb_build_object(
        'collected', (
          select coalesce(sum(p.amount), 0) from public.payments p
          where p.property_id = v.property_id and p.status = 'confirmed' and p.method <> 'deposit'
            and p.paid_on >= date_trunc('month', v_today)::date
            and p.paid_on < (date_trunc('month', v_today) + interval '1 month')::date),
        'late', (select count(*) from public.rent_owed(v.property_id) o where o.oldest_due < v_today),
        'overdue', (select coalesce(sum(o.overdue), 0) from public.rent_owed(v.property_id) o),
        'payments', (select count(*) from public.payments p where p.property_id = v.property_id and p.status = 'pending'),
        'rates', (select count(*) from public.rate_decisions r where r.property_id = v.property_id and r.status = 'waiting'),
        'notices', (
          select count(*) from public.tenancies t
          where t.property_id = v.property_id and t.notice_request_on is not null and t.move_out_date is null),
        'residents', (
          select count(*) from public.tenancies t
          where t.property_id = v.property_id and t.status = 'pending'
            and exists (select 1 from public.id_documents d where d.tenancy_id = t.id and d.status = 'uploaded')));
    else
      v_out := v_out || jsonb_build_object('cash_waiting', (
        select count(*) from public.payments p
        where p.property_id = v.property_id and p.status = 'pending' and p.recorded_by = v.user_id));
    end if;

  when 'rent_due' then
    select jsonb_build_object('count', count(*),
      'rows', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'room', x.room, 'due', x.due, 'oldest_due', x.oldest_due)
        order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
      || case when v_owner then jsonb_build_object('total', coalesce(sum(x.due), 0)) else '{}'::jsonb end
    into v_out
    from (select o.*, row_number() over (order by o.due desc, o.room, o.name) as n from public.rent_owed(v.property_id) o) x;

  when 'empty_beds' then
    with b as (
      select r.name as room, f.sort as fsort, r.sort as rsort, s.status, exists (
        select 1 from public.invites i where i.bed_id = s.bed_id and i.used_at is null and i.revoked_at is null
          and i.expires_at > now()) as held
      from public.bed_status s join public.rooms r on r.id = s.room_id join public.floors f on f.id = r.floor_id
      where s.property_id = v.property_id
    ), rooms as (
      select room, count(*) as beds, count(*) filter (where held) as held,
             row_number() over (order by min(fsort), min(rsort), room) as n
      from b where status = 'vacant' group by room
    )
    select jsonb_build_object(
      'total', (select count(*) from b where status = 'vacant'),
      'leaving', (select count(*) from b where status = 'on_notice'),
      'rooms', (select count(*) from rooms),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('room', room, 'beds', beds, 'held', held) order by n)
                        from rooms where n <= c_max), '[]'::jsonb))
    into v_out;

  when 'find_resident' then
    -- One person, or everyone in a room and its empty beds.
    select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object(
      'name', x.name, 'room', x.room, 'bed', x.label, 'status', x.status,
      'since', x.join_date, 'joining_on', x.joining_on, 'leaving_on', x.leaving_on,
      'due', o.due, 'oldest_due', o.oldest_due,
      'complaints', (select count(*) from public.complaints c where c.tenancy_id = x.tenancy_id and c.status <> 'fixed')
    ) order by x.label, x.ord), '[]'::jsonb))
    into v_out
    from (
      select r.name as room, s.label, y.*
      from public.bed_status s
      join public.rooms r on r.id = s.room_id
      cross join lateral (values
        (s.tenancy_id, s.tenant_name, case when s.status = 'on_notice' then 'leaving' else 'staying' end,
         s.join_date, null::date, s.leaving_on, 1),
        (s.next_tenancy_id, s.next_tenant_name, 'joining', null::date, s.joining_on, null::date, 2),
        (null::uuid, null::text, case when s.status = 'blocked' then 'blocked' else 'empty' end,
         null::date, null::date, null::date, 3)
      ) as y(tenancy_id, name, status, join_date, joining_on, leaving_on, ord)
      where s.property_id = v.property_id
        and case when p_tenancy_id is not null then y.tenancy_id = p_tenancy_id
                 else r.name = p_room and case when y.ord = 3 then s.status in ('vacant', 'blocked') else y.tenancy_id is not null end end
    ) x
    left join public.rent_owed(v.property_id) o on o.tenancy_id = x.tenancy_id;

  when 'complaints' then
    select jsonb_build_object('count', count(*),
      'rows', coalesce(jsonb_agg(jsonb_build_object('room', x.room, 'category', x.category, 'fixing', x.status = 'in_progress',
        'days', x.days) order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
    into v_out
    from (
      select c.category, c.status, floor(extract(epoch from now() - c.created_at) / 86400)::integer as days,
             row_number() over (order by c.created_at, c.id) as n,
             (select r.name from public.bed_status s join public.rooms r on r.id = s.room_id
              where s.property_id = v.property_id and s.tenancy_id = c.tenancy_id limit 1) as room
      from public.complaints c where c.property_id = v.property_id and c.status <> 'fixed'
    ) x;

  when 'cash_with_warden' then
    -- Cash a warden recorded that the owner hasn't confirmed or rejected; handovers included.
    if v_owner then
      select jsonb_build_object('wardens', coalesce(jsonb_agg(jsonb_build_object(
        'name', x.name, 'count', x.n, 'amount', x.amount) order by x.amount desc, x.name), '[]'::jsonb))
      into v_out
      from (
        select coalesce(pr.full_name, 'Warden') as name, count(*) as n, sum(p.amount) as amount
        from public.payments p left join public.profiles pr on pr.id = p.recorded_by
        where p.property_id = v.property_id and p.status = 'pending' and p.method = 'cash' and p.recorded_role = 'warden'
        group by p.recorded_by, pr.full_name
      ) x;
    else
      select jsonb_build_object('count', count(*),
        'rows', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'amount', x.amount, 'paid_on', x.paid_on)
          order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
      into v_out
      from (
        select public.wa_resident_name(p.tenancy_id) as name, p.amount, p.paid_on,
               row_number() over (order by p.paid_on, p.created_at, p.id) as n
        from public.payments p
        where p.property_id = v.property_id and p.status = 'pending' and p.method = 'cash' and p.recorded_by = v.user_id
      ) x;
    end if;
  else
    raise exception 'Unknown answer' using errcode = '22023';
  end case;

  return jsonb_build_object('pg', v.pg_name, 'role', v.role, 'today', v_today, 'data', v_out);
end;
$$;

revoke execute on function public.rent_owed(uuid) from public, anon, authenticated;
revoke execute on function public.staff_rent_owed(uuid) from public, anon;
revoke execute on function public.wa_answer(text, uuid, text, uuid, text) from public;
grant execute on function public.staff_rent_owed(uuid) to authenticated;
grant execute on function public.wa_answer(text, uuid, text, uuid, text) to anon, authenticated;
