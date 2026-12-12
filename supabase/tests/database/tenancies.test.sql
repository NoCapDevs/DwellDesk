-- Tenancies (1.5) and bed status (1.4): no double-booking, history kept, every status,
-- warden scope (no money), org isolation, no direct writes.
-- Specs: docs/specs/2026-12-12-tenancies, docs/specs/2026-12-12-bed-board
begin;
-- Hosted runs log in as a temporary CLI role: act as postgres (as local runs do) and make
-- pgTAP visible. Both are no-ops locally.
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(32);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner.a@t.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'owner.b@t.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'warden@t.test',  now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.bed(p_room text, p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = p_room and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;
create function pg_temp.status(p_room text, p_label text) returns text language sql as $$
  select status from public.bed_status where bed_id = pg_temp.bed(p_room, p_label);
$$;

-- ---------- fixtures ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select set_config('t.p2', public.create_property(current_setting('t.org')::uuid, 'HSR', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":3},{"name":"102","beds":2}]'::jsonb);
select public.add_rooms_bulk(current_setting('t.p2')::uuid, 'Floor 2', '[{"name":"201","beds":1}]'::jsonb);
set local role postgres;
update public.beds set blocked = true where id = pg_temp.bed('101', 'C');

insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000f3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000f3';

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select public.create_organization('Lotus Hostel');
set local role postgres;

-- ---------- owner A adds tenants ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.t1', public.add_tenant(pg_temp.bed('101', 'A'), 'Asha Rao', '+919800000101', 'Asha@Example.com',
  public.today_ist() - 30, 900000)::text, true);
select ok(current_setting('t.t1') <> '', 'owner adds a tenant to an empty bed');

select throws_ok(
  format($$ select public.add_tenant(%L, 'Bina', '+919800000102', null, public.today_ist(), 800000) $$, pg_temp.bed('101', 'A')),
  '23P01', 'This bed is taken for those dates', 'a taken bed cannot be booked again');
select throws_ok(
  format($$ select public.add_tenant(%L, 'Asha Rao', '+919800000101', null, public.today_ist(), 800000) $$, pg_temp.bed('101', 'B')),
  '23505', 'This person already has a bed', 'one person cannot hold two beds at once');
select throws_ok(
  format($$ select public.add_tenant(%L, 'Chitra', '+919800000103', null, public.today_ist(), 800000) $$, pg_temp.bed('101', 'C')),
  '22023', 'This bed is blocked', 'a blocked bed is refused');
select throws_ok(
  format($$ select public.add_tenant(%L, 'Chitra', '+919800000103', null, public.today_ist(), 812345) $$, pg_temp.bed('102', 'A')),
  '22023', 'Enter the monthly rent in whole rupees', 'rent must be whole rupees');
select throws_ok(
  format($$ select public.add_tenant(%L, 'Chitra', '12345', null, public.today_ist(), 800000) $$, pg_temp.bed('102', 'A')),
  '22023', null, 'a bad phone is refused');

select set_config('t.t2', public.add_tenant(pg_temp.bed('101', 'B'), 'Bina Shah', '+919800000102', null,
  public.today_ist() + 10, 850000, '[{"code":"food","label":"Food","monthly_amount":300000}]'::jsonb)::text, true);

-- ---------- statuses ----------
select is(pg_temp.status('101', 'A'), 'occupied', 'staying today → occupied');
select is((select tenant_name from public.bed_status where bed_id = pg_temp.bed('101', 'A')), 'Asha Rao', 'shows the tenant');
select is(pg_temp.status('101', 'B'), 'reserved', 'joining later → reserved');
select is((select joining_on from public.bed_status where bed_id = pg_temp.bed('101', 'B')), public.today_ist() + 10, 'shows the joining date');
select is(pg_temp.status('101', 'C'), 'blocked', 'blocked bed → blocked');
select is(pg_temp.status('102', 'A'), 'vacant', 'nobody → vacant');

-- ---------- rent history ----------
select throws_ok(
  format($$ select public.change_rent(%L, public.today_ist() - 30, 950000) $$, current_setting('t.t1')),
  '22023', null, 'a new rent cannot replace the current one');
select lives_ok(
  format($$ select public.change_rent(%L, public.today_ist() + 5, 950000) $$, current_setting('t.t1')),
  'rent change from a later date');
select is(
  (select array_agg(monthly_rent order by effective_from) from public.tenancy_terms where tenancy_id = current_setting('t.t1')::uuid),
  array[900000, 950000]::bigint[], 'rent change adds a term; the old one stays');

-- ---------- leaving, back-to-back, moving ----------
select lives_ok(
  format($$ select public.set_move_out(%L, public.today_ist() + 20) $$, current_setting('t.t1')),
  'owner sets a leaving date');
select is(pg_temp.status('101', 'A'), 'on_notice', 'leaving date set → on notice');
select set_config('t.t3', public.add_tenant(pg_temp.bed('101', 'A'), 'Divya', '+919800000104', null,
  public.today_ist() + 21, 900000)::text, true);
select ok(current_setting('t.t3') <> '', 'the next tenant can join the day after');
select throws_ok(
  format($$ select public.set_move_out(%L, null) $$, current_setting('t.t1')),
  '23P01', null, 'cannot cancel leaving when someone is joining the bed');

select lives_ok(
  format($$ select public.move_tenant(%L, %L, public.today_ist()) $$, current_setting('t.t1'), pg_temp.bed('102', 'A')),
  'owner moves the tenant to another bed');
select is(pg_temp.status('102', 'A'), 'on_notice', 'new bed carries the leaving date');
select is(pg_temp.status('101', 'A'), 'reserved', 'old bed now waits for the next tenant');
select is((select count(*)::int from public.bed_assignments where tenancy_id = current_setting('t.t1')::uuid), 2,
  'moving keeps the old stay as history');
select throws_ok(
  format($$ select public.move_tenant(%L, %L, public.today_ist() + 1) $$, current_setting('t.t1'), pg_temp.bed('201', 'A')),
  'P0002', null, 'cannot move to another building');

-- a past stay frees the bed
select set_config('t.t4', public.add_tenant(pg_temp.bed('102', 'B'), 'Esha', '+919800000105', null,
  public.today_ist() - 60, 700000)::text, true);
select public.set_move_out(current_setting('t.t4')::uuid, public.today_ist() - 1);
set local role postgres;
insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, status, from_date)
  values (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, pg_temp.bed('102', 'B'),
          current_setting('t.t4')::uuid, 'cancelled', public.today_ist() - 5);
select is(pg_temp.status('102', 'B'), 'vacant', 'left yesterday (and a cancelled stay) → vacant');
select throws_ok(
  format($$ insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date)
            values (%L, %L, %L, %L, public.today_ist()) $$,
    current_setting('t.org'), current_setting('t.p1'), pg_temp.bed('102', 'A'), current_setting('t.t4')),
  '23P01', null, 'the database itself refuses overlapping stays');

-- ---------- warden ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select is((select count(*)::int from public.bed_status), 5, 'warden sees only their building''s beds');
select is((select tenant_name from public.bed_status where bed_id = pg_temp.bed('102', 'A')), 'Asha Rao', 'warden sees who stays');
select is((select count(*)::int from public.tenancy_terms), 0, 'warden sees no rent');
select throws_ok(
  format($$ select public.add_tenant(%L, 'X', '+919800000199', null, public.today_ist(), 800000) $$, pg_temp.bed('102', 'B')),
  '42501', null, 'warden cannot add tenants');
set local role postgres;

-- ---------- other org, direct writes ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select is((select count(*)::int from public.tenants) + (select count(*)::int from public.bed_status), 0,
  'owner B sees no tenants or beds of org A');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select throws_ok(
  format($$ insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, created_by)
            values (%L, %L, public.today_ist() + 9, 100000, auth.uid()) $$, current_setting('t.org'), current_setting('t.t1')),
  '42501', null, 'no direct writes, even for the owner');
set local role postgres;

select * from finish();
rollback;
