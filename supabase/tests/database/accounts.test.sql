-- Accounts (roadmap 1.1, 1.2): owner sign-up, one account per email, wardens by name, welcome.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'asha@example.com',   now(), 'authenticated', 'authenticated'), -- new owner
  ('00000000-0000-0000-0000-0000000000e2', 'ravi@example.com',   now(), 'authenticated', 'authenticated'), -- warden to be
  ('00000000-0000-0000-0000-0000000000e3', 'nobody@example.com', now(), 'authenticated', 'authenticated'), -- no account
  ('00000000-0000-0000-0000-0000000000e4', 'one@example.com',    now(), 'authenticated', 'authenticated'); -- owner, no comma

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

-- ---------- create_owner_account ----------
select throws_ok($$ select public.create_owner_account('Asha', 'Sunrise', 'Wakad, Pune') $$,
  '42501', 'Not signed in', 'needs a signed-in user');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok($$ select public.create_owner_account('  ', 'Sunrise', 'Wakad, Pune') $$,
  '22023', 'Enter your name', 'needs a name');
select throws_ok($$ select public.create_owner_account('Asha', '', 'Wakad, Pune') $$,
  '22023', 'Enter your PG''s name', 'needs a PG name');
select throws_ok($$ select public.create_owner_account('Asha', 'Sunrise', ' ') $$,
  '22023', 'Enter the area and city', 'needs an area and city');
select throws_ok($$ select public.create_owner_account('Asha', 'Sunrise', 'Wakad,') $$,
  '22023', null, 'needs a city after the comma');

select set_config('t.p1',
  public.create_owner_account('Asha Rao', 'Sunrise Residency', 'Old Mill Road, Wakad, Pune')::text, true);
set local role postgres;

select is((select count(*)::int from public.memberships
           where user_id = '00000000-0000-0000-0000-0000000000e1' and role = 'owner' and status = 'active'),
  1, 'the owner gets one owner membership');
select is((select (name, area, city)::text from public.properties where id = current_setting('t.p1')::uuid),
  '("Sunrise Residency","Old Mill Road, Wakad",Pune)', 'city after the last comma, area before it');
select is((select o.name from public.organizations o join public.properties p on p.org_id = o.id
           where p.id = current_setting('t.p1')::uuid), 'Sunrise Residency', 'the account is named after the PG');
select ok(exists (select 1 from public.property_settings where property_id = current_setting('t.p1')::uuid),
  'the PG gets its settings row');
select is((select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000e1'),
  'Asha Rao', 'the owner''s name is saved');
select ok((select welcomed_at is not null from public.memberships
           where user_id = '00000000-0000-0000-0000-0000000000e1'), 'an owner needs no warden welcome');
select is((select count(*)::int from public.audit_log a join public.properties p on p.org_id = a.org_id
           where p.id = current_setting('t.p1')::uuid and a.action in ('org.created', 'property.created')),
  2, 'account and PG creation are audited');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok($$ select public.create_owner_account('Asha', 'Second', 'Baner, Pune') $$,
  '23505', 'This email already has an account', 'one email, one account');

-- No comma: the whole text is the city.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select set_config('t.p4', public.create_owner_account('One', 'Solo PG', 'Indore')::text, true);
set local role postgres;
select is((select (area is null and city = 'Indore') from public.properties where id = current_setting('t.p4')::uuid),
  true, 'no comma: city only');

-- ---------- wardens by name + email + PG ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.org', (select org_id::text from public.properties where id = current_setting('t.p1')::uuid), true);
select lives_ok(format($$ select public.invite_staff_email(%L, 'Ravi@Example.com', array[%L]::uuid[], ' Ravi Kumar ') $$,
  current_setting('t.org'), current_setting('t.p1')), 'owner adds a warden by name, email and PG');
select is((select full_name from public.staff_invites where email = 'ravi@example.com' and status = 'pending'),
  'Ravi Kumar', 'the invite keeps the warden''s name');
set local role postgres;

-- The warden signs in for the first time.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select is(public.accept_staff_invites(), 1, 'the warden joins');
select is(public.staff_welcome() ->> 'added_by', 'Asha', 'the welcome says who added them');
select is(public.staff_welcome() -> 'places' -> 0 ->> 'name', 'Sunrise Residency', 'and where');
select is(public.staff_welcome() ->> 'first_name', 'Ravi', 'their name comes from the invite');
set local role postgres;
select is((select added_by from public.memberships where user_id = '00000000-0000-0000-0000-0000000000e2'),
  '00000000-0000-0000-0000-0000000000e1'::uuid, 'the membership records who added them');

-- Someone else can't mark the warden welcomed; the warden can.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select is(public.staff_welcome(), null, 'no account, no welcome');
select public.mark_welcomed((select id from public.memberships where user_id = '00000000-0000-0000-0000-0000000000e2'));
set local role postgres;
select ok((select welcomed_at is null from public.memberships where user_id = '00000000-0000-0000-0000-0000000000e2'),
  'only the warden can mark their own welcome');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select public.mark_welcomed((select (public.staff_welcome() ->> 'membership_id')::uuid));
select is(public.staff_welcome(), null, 'the welcome shows once');

select * from finish();
rollback;
