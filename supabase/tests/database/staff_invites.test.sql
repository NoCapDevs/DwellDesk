-- Staff invites (roadmap 1.2): invite → accept → scoped access; cross-org; owner-only actions.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, phone, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', '919800000001', 'authenticated', 'authenticated'), -- owner A
  ('00000000-0000-0000-0000-00000000000b', '919800000002', 'authenticated', 'authenticated'), -- owner B
  ('00000000-0000-0000-0000-0000000000a1', '919800000003', 'authenticated', 'authenticated'), -- future warden
  ('00000000-0000-0000-0000-0000000000a2', '919800000004', 'authenticated', 'authenticated'); -- stranger

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('t.org_a', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org_a')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select set_config('t.p2', public.create_property(current_setting('t.org_a')::uuid, 'HSR', 'Bengaluru', null)::text, true);
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select set_config('t.org_b', public.create_organization('Lotus Hostel')::text, true);
select set_config('t.pb', public.create_property(current_setting('t.org_b')::uuid, 'Andheri', 'Mumbai', null)::text, true);
reset role;

-- ---------- owner A invites ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok(
  format($$ select public.invite_staff(%L, '+919800000003', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.pb')),
  'P0002', 'Building not found', 'cannot assign another org''s building');
select throws_ok(
  format($$ select public.invite_staff(%L, '12345', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  '22023', null, 'rejects a bad phone number');
select throws_ok(
  format($$ select public.invite_staff(%L, '+919800000003', '{}'::uuid[]) $$, current_setting('t.org_a')),
  '22023', null, 'needs at least one building');
select throws_ok(
  format($$ select public.invite_staff(%L, '+919800000003', array[%L]::uuid[]) $$,
    current_setting('t.org_b'), current_setting('t.pb')),
  '42501', null, 'owner A cannot invite into org B');
select lives_ok(
  format($$ select public.invite_staff(%L, '+919800000003', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  'owner A invites a warden for Koramangala');
select throws_ok(
  format($$ select public.invite_staff(%L, '+919800000001', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  '23505', null, 'cannot invite someone already on staff');
select is((select count(*)::int from public.staff_invites where status = 'pending'), 1, 'owner A sees the pending invite');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.staff_invites), 0, 'owner B sees no invites of org A');
reset role;

-- ---------- a stranger signing in accepts nothing ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select is(public.accept_staff_invites(), 0, 'a stranger accepts no invites');
select is((select count(*)::int from public.properties), 0, 'a stranger sees no properties');
reset role;

-- ---------- the warden signs in ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is(public.accept_staff_invites(), 1, 'warden accepts the invite on sign-in');
select is(public.accept_staff_invites(), 0, 'accepting again is a no-op');
select is((select count(*)::int from public.properties), 1, 'warden sees exactly one building');
select is((select id::text from public.properties), current_setting('t.p1'), 'it is the assigned building');
select is((select count(*)::int from public.staff_invites), 0, 'warden cannot read invites');
select throws_ok(
  format($$ select public.invite_staff(%L, '+919800000004', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  '42501', null, 'a warden cannot invite staff');
reset role;

-- ---------- owner changes buildings, then removes the warden ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('t.wm', (select membership_id::text from public.staff_list where role = 'warden'), true);
select lives_ok(
  format($$ select public.set_staff_properties(%L, array[%L]::uuid[]) $$, current_setting('t.wm'), current_setting('t.p2')),
  'owner moves the warden to HSR');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select name from public.properties), 'HSR', 'warden now sees only HSR');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok(format($$ select public.remove_staff(%L) $$, current_setting('t.wm')), 'owner removes the warden');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.properties), 0, 'a removed warden sees nothing');
reset role;

select * from finish();
rollback;
