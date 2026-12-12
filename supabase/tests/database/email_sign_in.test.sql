-- Email sign-in: invites by email, accept by confirmed email only, profile email, cross-org.
-- Spec: docs/specs/2026-12-12-email-sign-in/spec.md
begin;
-- Hosted runs log in as a temporary CLI role: act as postgres (as local runs do) and make
-- pgTAP visible. Both are no-ops locally.
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(21);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'Owner.A@Example.com', now(), 'authenticated', 'authenticated'), -- owner A
  ('00000000-0000-0000-0000-0000000000e2', 'owner.b@example.com', now(), 'authenticated', 'authenticated'), -- owner B
  ('00000000-0000-0000-0000-0000000000e3', 'warden@example.com',  now(), 'authenticated', 'authenticated'), -- future warden
  ('00000000-0000-0000-0000-0000000000e4', 'late@example.com',    null,  'authenticated', 'authenticated'); -- unconfirmed

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

select is((select email from public.profiles where id = '00000000-0000-0000-0000-0000000000e1'),
  'owner.a@example.com', 'sign-up copies the email to the profile in lower case');
select is((select phone from public.profiles where id = '00000000-0000-0000-0000-0000000000e1'),
  null, 'an email user has no phone');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.org_a', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org_a')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select set_config('t.org_b', public.create_organization('Lotus Hostel')::text, true);
select set_config('t.pb', public.create_property(current_setting('t.org_b')::uuid, 'Andheri', 'Mumbai', null)::text, true);
set local role postgres;

-- ---------- owner A invites by email ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok(
  format($$ select public.invite_staff_email(%L, 'not-an-email', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  '22023', 'Enter a valid email address', 'rejects a bad email');
select throws_ok(
  format($$ select public.invite_staff_email(%L, 'warden@example.com', '{}'::uuid[]) $$, current_setting('t.org_a')),
  '22023', null, 'needs at least one building');
select throws_ok(
  format($$ select public.invite_staff_email(%L, 'warden@example.com', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.pb')),
  'P0002', 'Building not found', 'cannot assign another org''s building');
select throws_ok(
  format($$ select public.invite_staff_email(%L, 'warden@example.com', array[%L]::uuid[]) $$,
    current_setting('t.org_b'), current_setting('t.pb')),
  '42501', null, 'owner A cannot invite into org B');
select throws_ok(
  format($$ select public.invite_staff_email(%L, 'OWNER.a@example.com', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  '23505', null, 'cannot invite someone already on staff (any letter case)');
select lives_ok(
  format($$ select public.invite_staff_email(%L, '  Warden@Example.com ', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  'owner A invites a warden by email');
select lives_ok(
  format($$ select public.invite_staff_email(%L, 'warden@example.com', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  're-inviting the same email works');
select is(
  (select array_agg(email || ':' || status::text order by created_at) from public.staff_invites),
  array['warden@example.com:revoked', 'warden@example.com:pending'],
  'the re-invite replaces the older one; email stored trimmed and lower case');
select lives_ok(
  format($$ select public.invite_staff_email(%L, 'late@example.com', array[%L]::uuid[]) $$,
    current_setting('t.org_a'), current_setting('t.p1')),
  'owner A invites an address that has not been confirmed yet');
set local role postgres;

select throws_ok(
  format($$ insert into public.staff_invites (org_id, phone, email, invited_by)
            values (%L, '+919800000009', 'x@example.com', '00000000-0000-0000-0000-0000000000e1') $$,
    current_setting('t.org_a')),
  '23514', null, 'an invite has a phone or an email, not both');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select is((select count(*)::int from public.staff_invites), 0, 'owner B sees no invites of org A');
set local role postgres;

-- ---------- an unconfirmed email accepts nothing ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select is(public.accept_staff_invites(), 0, 'an unconfirmed email accepts no invites');
select is((select count(*)::int from public.properties), 0, 'and sees no buildings');
set local role postgres;

-- ---------- the warden signs in with the email ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select is(public.accept_staff_invites(), 1, 'the warden accepts the email invite');
select is(public.accept_staff_invites(), 0, 'accepting again does nothing');
select is(
  (select array_agg(id) from public.properties),
  array[current_setting('t.p1')::uuid],
  'the warden sees only Koramangala');
select is((select count(*)::int from public.staff_list where user_id <> '00000000-0000-0000-0000-0000000000e3'), 0, 'a warden sees no other staff');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select is(
  (select email from public.staff_list where role = 'warden'),
  'warden@example.com', 'the owner sees the warden''s email');
select is(
  (select count(*)::int from public.audit_log where action = 'staff.invited' and details ->> 'by' = 'email'),
  3, 'email invites are audited');
set local role postgres;

select * from finish();
rollback;
