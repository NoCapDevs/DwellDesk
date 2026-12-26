-- WhatsApp task 14: each morning, are WhatsApp's figures the website's?
-- Spec: docs/specs/2026-12-26-wa-task-14-release/spec.md

-- As before, but the beds are read once instead of again for every resident: 35 ms became 5 for a PG of 40.
create or replace function public.rent_owed(p_property_id uuid)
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
  ), places as materialized (
    select s.tenancy_id, s.next_tenancy_id, r.name as room, s.label
    from public.bed_status s join public.rooms r on r.id = s.room_id where s.property_id = p_property_id
  )
  select o.id, n.full_name, b.room, b.label, o.due::bigint, bills.oldest_due, coalesce(bills.overdue, 0)
  from owed o
  join public.tenants n on n.id = o.tenant_id
  left join bills on bills.tenancy_id = o.id
  left join lateral (
    select s.room, s.label from places s where o.id in (s.tenancy_id, s.next_tenancy_id)
    order by (s.tenancy_id = o.id) desc nulls last limit 1
  ) b on true
  where o.due > 0
  order by o.due desc, b.room, n.full_name;
$$;

-- wa_answer without the message that asks, unchanged: the check must get exactly what WhatsApp would say.
create function public.wa_answer_for(
  p_property_id uuid, p_user_id uuid, p_role public.membership_role, p_item text, p_tenancy_id uuid default null, p_room text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_max   constant integer := 10;
  v_owner constant boolean := p_role = 'owner';
  v_today date := public.today_ist();
  v_out   jsonb;
begin
  case p_item
  when 'today' then
    select jsonb_build_object(
      'beds', count(*), 'filled', count(*) filter (where b.status in ('occupied', 'on_notice')))
      || case when v_owner then '{}'::jsonb else jsonb_build_object(
        'joining', count(*) filter (where b.status = 'reserved' and b.joining_on <= v_today + 7),
        'leaving', count(*) filter (where b.status = 'on_notice' and b.leaving_on <= v_today + 7)) end
    into v_out from public.bed_status b where b.property_id = p_property_id;
    v_out := v_out || (
      select jsonb_build_object('complaints', count(*),
        'old_complaints', count(*) filter (where c.created_at < now() - interval '48 hours'))
      from public.complaints c where c.property_id = p_property_id and c.status <> 'fixed');
    if v_owner then
      v_out := v_out || jsonb_build_object(
        'collected', (
          select coalesce(sum(p.amount), 0) from public.payments p
          where p.property_id = p_property_id and p.status = 'confirmed' and p.method <> 'deposit'
            and p.paid_on >= date_trunc('month', v_today)::date
            and p.paid_on < (date_trunc('month', v_today) + interval '1 month')::date),
        'late', (select count(*) from public.rent_owed(p_property_id) o where o.oldest_due < v_today),
        'overdue', (select coalesce(sum(o.overdue), 0) from public.rent_owed(p_property_id) o),
        'payments', (select count(*) from public.payments p where p.property_id = p_property_id and p.status = 'pending'),
        'rates', (select count(*) from public.rate_decisions r where r.property_id = p_property_id and r.status = 'waiting'
          and exists (select 1 from public.tenancies t where t.id = r.tenancy_id and t.status <> 'cancelled')),
        'notices', (
          select count(*) from public.tenancies t
          where t.property_id = p_property_id and t.notice_request_on is not null and t.move_out_date is null),
        'residents', (
          select count(*) from public.tenancies t
          where t.property_id = p_property_id and t.status = 'pending'
            and exists (select 1 from public.id_documents d where d.tenancy_id = t.id and d.status = 'uploaded')));
    else
      v_out := v_out || jsonb_build_object('cash_waiting', (
        select count(*) from public.payments p
        where p.property_id = p_property_id and p.status = 'pending' and p.recorded_by = p_user_id));
    end if;

  when 'rent_due' then
    select jsonb_build_object('count', count(*),
      'rows', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'room', x.room, 'due', x.due, 'oldest_due', x.oldest_due)
        order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
      || case when v_owner then jsonb_build_object('total', coalesce(sum(x.due), 0)) else '{}'::jsonb end
    into v_out
    from (select o.*, row_number() over (order by o.due desc, o.room, o.name) as n from public.rent_owed(p_property_id) o) x;

  when 'empty_beds' then
    with b as (
      select r.name as room, f.sort as fsort, r.sort as rsort, s.status, exists (
        select 1 from public.invites i where i.bed_id = s.bed_id and i.used_at is null and i.revoked_at is null
          and i.expires_at > now()) as held
      from public.bed_status s join public.rooms r on r.id = s.room_id join public.floors f on f.id = r.floor_id
      where s.property_id = p_property_id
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
      where s.property_id = p_property_id
        and case when p_tenancy_id is not null then y.tenancy_id = p_tenancy_id
                 else r.name = p_room and case when y.ord = 3 then s.status in ('vacant', 'blocked') else y.tenancy_id is not null end end
    ) x
    left join public.rent_owed(p_property_id) o on o.tenancy_id = x.tenancy_id;

  when 'complaints' then
    select jsonb_build_object('count', count(*),
      'rows', coalesce(jsonb_agg(jsonb_build_object('room', x.room, 'category', x.category, 'fixing', x.status = 'in_progress',
        'days', x.days) order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
    into v_out
    from (
      select c.category, c.status, floor(extract(epoch from now() - c.created_at) / 86400)::integer as days,
             row_number() over (order by c.created_at, c.id) as n,
             (select r.name from public.bed_status s join public.rooms r on r.id = s.room_id
              where s.property_id = p_property_id and s.tenancy_id = c.tenancy_id limit 1) as room
      from public.complaints c where c.property_id = p_property_id and c.status <> 'fixed'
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
        where p.property_id = p_property_id and p.status = 'pending' and p.method = 'cash' and p.recorded_role = 'warden'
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
        where p.property_id = p_property_id and p.status = 'pending' and p.method = 'cash' and p.recorded_by = p_user_id
      ) x;
    end if;
  else
    raise exception 'Unknown answer' using errcode = '22023';
  end case;

  return v_out;
end;
$$;

revoke all on function public.wa_answer_for(uuid, uuid, public.membership_role, text, uuid, text) from public, anon, authenticated;

create or replace function public.wa_answer(p_key text, p_message_id uuid, p_item text, p_tenancy_id uuid, p_room text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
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
  return jsonb_build_object('pg', v.pg_name, 'role', v.role, 'today', public.today_ist(),
    'data', public.wa_answer_for(v.property_id, v.user_id, v.role, p_item, p_tenancy_id, p_room));
end;
$$;

-- ---------- the website's figures ----------
-- Worked out as its pages do (apps/web/lib/rent-view.ts, bed-board-model.ts, app/(owner)/owner/page.tsx), from
-- the same views and with the owner's own access. So it switches to their role, which a "security definer"
-- function can't do: only the scheduler and the SQL editor can run this.
create function public.wa_web_figures(p_property_id uuid, p_owner uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_role   text := current_setting('role');
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_today  date := public.today_ist();
  v_month  date := date_trunc('month', public.today_ist())::date;
  v        jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_owner, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', '', true), set_config('role', 'authenticated', true);
  select jsonb_build_object(
    -- Room by room, like the page ("offset 0" keeps it so): otherwise it checks the owner's access to every bed of every PG.
    'beds', (select count(*) from public.floors f
             cross join lateral (select r.id from public.rooms r where r.floor_id = f.id offset 0) r
             cross join lateral (select from public.beds x where x.room_id = r.id offset 0) x
             where f.property_id = p_property_id),
    'filled', b.filled, 'empty', b.empty, 'leaving', b.leaving,
    'collected', m.collected, 'payments', m.payments, 'cash', m.cash, 'cash_count', m.cash_count,
    'owed', o.owed, 'owing', o.owing, 'late', o.late, 'overdue', o.overdue,
    'complaints', c.open, 'old_complaints', c.old,
    'rates', (select count(*) from public.rate_decisions d join public.tenancies t on t.id = d.tenancy_id
              where d.property_id = p_property_id and d.status not in ('approved', 'flagged') and t.status <> 'cancelled'),
    'notices', (select count(*) from public.tenancies t
                where t.property_id = p_property_id and t.notice_request_on is not null and t.move_out_date is null),
    'residents', (select count(*) from public.tenancies t
                  where t.property_id = p_property_id and t.status = 'pending'
                    and exists (select 1 from public.id_documents d where d.tenancy_id = t.id and d.status = 'uploaded')))
    || o.each
  into v
  from (
    select count(*) filter (where s.status in ('occupied', 'on_notice')) as filled,
           count(*) filter (where s.status = 'vacant') as empty, count(*) filter (where s.status = 'on_notice') as leaving
    from public.bed_status s where s.property_id = p_property_id) b
  cross join (
    select coalesce(sum(p.amount) filter (where p.status = 'confirmed' and p.method <> 'deposit'
             and p.paid_on >= v_month and p.paid_on < v_month + interval '1 month'), 0) as collected,
           count(*) filter (where p.status = 'pending') as payments,
           coalesce(sum(p.amount) filter (where p.status = 'pending' and p.method = 'cash' and p.recorded_role = 'warden'), 0) as cash,
           count(*) filter (where p.status = 'pending' and p.method = 'cash' and p.recorded_role = 'warden') as cash_count
    from public.payments p where p.property_id = p_property_id) m
  cross join (
    select coalesce(sum(t.due), 0) as owed, count(*) filter (where t.due > 0) as owing,
           count(*) filter (where t.due > 0 and t.oldest_due < v_today) as late,
           coalesce(sum((select sum(i.outstanding) from public.invoice_balances i
             where i.tenancy_id = t.tenancy_id and i.due_date < v_today)) filter (where t.oldest_due < v_today), 0) as overdue,
           coalesce(jsonb_object_agg('each:' || t.tenancy_id, jsonb_build_array(t.due, t.oldest_due)) filter (where t.due > 0), '{}') as each
    from public.tenancy_balances t where t.property_id = p_property_id) o
  cross join (
    select count(*) as open, count(*) filter (where x.created_at < now() - interval '48 hours') as old
    from public.complaints x where x.property_id = p_property_id and x.status <> 'fixed') c;
  perform set_config('role', v_role, true), set_config('request.jwt.claims', v_claims, true);
  return v;
end;
$$;

-- What WhatsApp would answer the owner, under the same names.
create function public.wa_own_figures(p_property_id uuid, p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with a as (
    select public.wa_answer_for(p_property_id, p_owner, 'owner', 'today') as today,
           public.wa_answer_for(p_property_id, p_owner, 'owner', 'rent_due') as rent,
           public.wa_answer_for(p_property_id, p_owner, 'owner', 'empty_beds') as empty,
           public.wa_answer_for(p_property_id, p_owner, 'owner', 'cash_with_warden') as cash
  )
  select a.today || jsonb_build_object('empty', a.empty -> 'total', 'leaving', a.empty -> 'leaving',
      'owed', a.rent -> 'total', 'owing', a.rent -> 'count',
      'cash', (select coalesce(sum((w ->> 'amount')::bigint), 0) from jsonb_array_elements(a.cash -> 'wardens') w),
      'cash_count', (select coalesce(sum((w ->> 'count')::bigint), 0) from jsonb_array_elements(a.cash -> 'wardens') w))
    -- What "rent due" and a resident's own answer both read.
    || (select coalesce(jsonb_object_agg('each:' || o.tenancy_id, jsonb_build_array(o.due, o.oldest_due)), '{}') from public.rent_owed(p_property_id) o)
  from a;
$$;

-- "Stable", so that both are read as of the same moment.
create function public.wa_figure_differences(p_property_id uuid, p_owner uuid) returns jsonb
language sql stable set search_path = '' as $$
  -- "materialized": otherwise both are worked out again for every figure compared.
  with f as materialized (select public.wa_web_figures(p_property_id, p_owner) as web, public.wa_own_figures(p_property_id, p_owner) as own)
  select coalesce(jsonb_agg(jsonb_build_object('figure', k.name, 'web', f.web -> k.name, 'whatsapp', f.own -> k.name) order by k.name), '[]')
  from f cross join lateral jsonb_object_keys(f.web || f.own) as k(name)
  where f.web -> k.name is distinct from f.own -> k.name;
$$;

-- ---------- each morning ----------
create table public.wa_figure_checks (
  id         uuid primary key default public.uuid_v7(),
  checked_at timestamptz not null default now(),
  checked    integer not null,             -- how many PGs there was time for
  live       integer not null,             -- of how many
  different  jsonb not null default '[]'   -- [{property_id, figures: [{figure, web, whatsapp}]}]; amounts: never shown in the app
);
create index wa_figure_checks_time_idx on public.wa_figure_checks (checked_at desc);
alter table public.wa_figure_checks enable row level security;
alter table public.wa_figure_checks force row level security;
revoke all on public.wa_figure_checks from anon, authenticated;

alter table public.wa_warnings drop constraint wa_warnings_kind_check;
alter table public.wa_warnings add constraint wa_warnings_kind_check check (kind in ('failures', 'waiting', 'typed', 'automatic', 'figures'));

-- Every live PG, those on WhatsApp first. Supabase stops a job after two minutes, so it stops itself before.
create function public.wa_check_figures(p_seconds integer default 90) returns text
language plpgsql set search_path = '' as $$
declare
  p       record;
  v_one   jsonb;
  v_all   jsonb := '[]';
  v_n     integer := 0;
  v_until timestamptz := clock_timestamp() + make_interval(secs => p_seconds);
begin
  for p in
    select g.id, coalesce(
      (select a.user_id from public.wa_pg_access a where a.property_id = g.id and a.role = 'owner'),
      (select m.user_id from public.memberships m where m.org_id = g.org_id and m.role = 'owner' and m.status = 'active' order by m.created_at limit 1)) as owner
    from public.properties g where g.live_at is not null
    order by public.wa_on(g.id, 'answers') desc, random()
  loop
    exit when clock_timestamp() >= v_until;
    begin
      v_one := public.wa_figure_differences(p.id, p.owner);
    exception when others then   -- also puts the role back
      v_one := jsonb_build_array(jsonb_build_object('figure', 'not_checked', 'error', sqlstate));
    end;
    v_n := v_n + 1;
    if v_one <> '[]' then
      v_all := v_all || jsonb_build_object('property_id', p.id, 'figures', v_one);
    end if;
  end loop;
  insert into public.wa_figure_checks (checked, live, different)
  values (v_n, (select count(*) from public.properties g where g.live_at is not null), v_all);
  if v_all <> '[]' then
    insert into public.wa_warnings (kind, amount, pg_ids)
    values ('figures', jsonb_array_length(v_all), array(select (x ->> 'property_id')::uuid from jsonb_array_elements(v_all) x));
  end if;
  return format('%s PGs checked, %s different', v_n, jsonb_array_length(v_all));
end;
$$;
revoke all on function public.wa_web_figures(uuid, uuid), public.wa_own_figures(uuid, uuid), public.wa_figure_differences(uuid, uuid),
  public.wa_check_figures(integer) from public, anon, authenticated;
select cron.schedule('wa-figures', '30 0 * * *', 'select public.wa_check_figures()');   -- 6 am India time

-- ---------- for the founder page: names of figures, never amounts ----------
create function public.wa_figures_now() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'at', c.checked_at, 'checked', c.checked, 'live', c.live,
    'different', coalesce((
      select jsonb_agg(jsonb_build_object('pg', p.name, 'city', p.city, 'figures', (
        select jsonb_agg(distinct split_part(f ->> 'figure', ':', 1)) from jsonb_array_elements(x -> 'figures') f)) order by lower(p.name), p.id)
      from jsonb_array_elements(c.different) x join public.properties p on p.id = (x ->> 'property_id')::uuid), '[]'::jsonb),
    -- The first check after the last difference.
    'same_since', (
      select min(s.checked_at) from public.wa_figure_checks s
      where s.checked_at > coalesce((select max(d.checked_at) from public.wa_figure_checks d where d.different <> '[]'), '-infinity')))
  from public.wa_figure_checks c order by c.checked_at desc limit 1;
$$;
revoke all on function public.wa_figures_now() from public, anon, authenticated;

create or replace function public.founder_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  g public.wa_settings;
begin
  perform public.require_founder();
  select * into g from public.wa_settings;
  return jsonb_build_object(
    -- Since when something that should have gone is waiting.
    'waiting_since', (select min(w.since) from (
      select min(created_at) as since from public.wa_messages where work_status in ('waiting', 'working')
      union all
      select min(next_try_at) from public.wa_messages
      where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear', 'email', 'emailing')
        and next_try_at <= now() and public.wa_open_hours(now())) w),
    'failed_today', (select count(*) from public.wa_failures() f where (f.at at time zone 'Asia/Kolkata')::date = public.today_ist()),
    'people', (select count(distinct wa_id) from public.wa_messages where place_at > now() - interval '24 hours'),
    'people_limit', g.people_limit,
    'emails', (select count(*) from public.wa_messages where emailed_at >= (public.today_ist()::timestamp at time zone 'Asia/Kolkata')),
    'emails_limit', g.emails_a_day,
    'email_on', g.email_on, 'assistant_on', g.assistant_on, 'messages_on', g.messages_on,
    'figures', public.wa_figures_now());
end;
$$;