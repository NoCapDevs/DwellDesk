-- RLS baseline: org isolation, warden scope, no direct writes to protected tables.
-- Spec: docs/specs/2026-12-09-staff-auth-orgs/spec.md
begin;
-- Hosted runs log in as a temporary CLI role: act as postgres (as local runs do) and make
-- pgTAP visible. Both are no-ops locally.
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

-- ---------- fixtures (as superuser) ----------
insert into auth.users (id, phone, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', '919800000001', 'authenticated', 'authenticated'), -- owner A
  ('00000000-0000-0000-0000-00000000000b', '919800000002', 'authenticated', 'authenticated'), -- owner B
  ('00000000-0000-0000-0000-0000000000a1', '919800000003', 'authenticated', 'authenticated'); -- warden A

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

-- Owner A creates org A with two properties.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('test.org_a', public.create_organization('Sunrise PG')::text, true);
select public.create_property(current_setting('test.org_a')::uuid, 'Sunrise Koramangala', 'Bengaluru', null);
select public.create_property(current_setting('test.org_a')::uuid, 'Sunrise HSR', 'Bengaluru', null);
set local role postgres;

-- Owner B creates org B with one property.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select set_config('test.org_b', public.create_organization('Lotus Hostel')::text, true);
select public.create_property(current_setting('test.org_b')::uuid, 'Lotus Andheri', 'Mumbai', null);
set local role postgres;

-- Warden A: member of org A, assigned only to Koramangala (set up as superuser; invites are 1.2).
insert into public.memberships (org_id, user_id, role)
  values (current_setting('test.org_a')::uuid, '00000000-0000-0000-0000-0000000000a1', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, p.id
  from public.memberships m
  join public.properties p on p.org_id = m.org_id and p.name = 'Sunrise Koramangala'
  where m.user_id = '00000000-0000-0000-0000-0000000000a1';

-- ---------- owner A ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');

select is((select count(*)::int from public.organizations), 1, 'owner A sees exactly one org');
select is((select name from public.organizations), 'Sunrise PG', 'owner A sees own org');
select is((select count(*)::int from public.properties), 2, 'owner A sees both own properties');
select is((select count(*)::int from public.properties where org_id = current_setting('test.org_b')::uuid), 0,
  'owner A sees zero properties of org B');
select is((select count(*)::int from public.memberships), 2, 'owner A sees all memberships in org A');
select is((select count(*)::int from public.memberships where org_id = current_setting('test.org_b')::uuid), 0,
  'owner A sees zero memberships of org B');
select is((select count(*)::int from public.audit_log), 3, 'owner A sees own org audit entries only (org + 2 properties)');
select is((select count(*)::int from public.membership_properties), 1, 'owner A sees warden assignment');
select is((select count(*)::int from public.profiles), 2, 'owner A sees own and warden profile, not owner B');

select throws_ok(
  $$ insert into public.properties (org_id, name, city)
     values (current_setting('test.org_b')::uuid, 'Sneaky', 'Pune') $$,
  '42501', null, 'owner A cannot insert a property into org B');

select is_empty(
  $$ update public.organizations set name = 'Hacked' where id = current_setting('test.org_b')::uuid returning id $$,
  'owner A cannot rename org B');

select throws_ok(
  $$ insert into public.organizations (name, created_by) values ('Direct', auth.uid()) $$,
  '42501', null, 'organizations cannot be inserted directly');

select throws_ok(
  $$ insert into public.audit_log (org_id, action, entity) values (current_setting('test.org_a')::uuid, 'x.y', 'z') $$,
  '42501', null, 'audit_log cannot be written directly');

select throws_ok(
  $$ delete from public.audit_log $$, '42501', null, 'audit_log cannot be deleted');

select throws_ok(
  $$ insert into public.memberships (org_id, user_id, role)
     values (current_setting('test.org_a')::uuid, '00000000-0000-0000-0000-00000000000b', 'owner') $$,
  '42501', null, 'memberships cannot be inserted directly');

select throws_ok(
  $$ select public.write_audit(current_setting('test.org_a')::uuid, 'x.y', 'z', null, '{}') $$,
  '42501', null, 'clients cannot call write_audit');

select throws_ok(
  $$ select count(*) from public.audit_log_2027_01 $$,
  '42501', null, 'audit partitions are not directly readable');

set local role postgres;

-- ---------- owner B ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.properties), 1, 'owner B sees only own property');
select is((select count(*)::int from public.audit_log where org_id = current_setting('test.org_a')::uuid), 0,
  'owner B sees zero audit rows of org A');
set local role postgres;

-- ---------- warden A ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.properties), 1, 'warden sees only the assigned property');
select is((select name from public.properties), 'Sunrise Koramangala', 'warden sees the right property');
select is((select count(*)::int from public.memberships), 1, 'warden sees only own membership');
select is((select count(*)::int from public.audit_log), 0, 'warden reads no audit log');
select throws_ok(
  $$ insert into public.properties (org_id, name, city)
     values (current_setting('test.org_a')::uuid, 'Warden added', 'Bengaluru') $$,
  '42501', null, 'warden cannot add a property');
set local role postgres;

select * from finish();
rollback;
