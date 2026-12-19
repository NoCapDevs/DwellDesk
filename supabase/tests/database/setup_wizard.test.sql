-- Setup in five steps and go-live (roadmap 1.3, 1.5): steps, live gate, cross-PG access.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(31);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'own-a@example.com', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'own-b@example.com', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'ward-a@example.com', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

select is((public.split_place('Old Mill Road, Wakad, Pune')).city, 'Pune', 'split_place: city after the last comma');
select is((public.split_place('Indore')).area, null, 'split_place: no comma, no area');

-- Owner A signs up: the PG starts in setup.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.p', public.create_owner_account('Asha Rao', 'Sunrise', 'Wakad, Pune')::text, true);
select set_config('t.org', (select org_id::text from public.properties where id = current_setting('t.p')::uuid), true);
select is((select (live_at is null and setup_step = 1) from public.properties where id = current_setting('t.p')::uuid),
  true, 'a new owner''s PG is not live and starts at step 1');

-- ① details
select throws_ok(format($$ select public.save_pg_details(%L, %L, 'Sunrise', 'Wakad, Pune', 'boys', '') $$,
  current_setting('t.org'), current_setting('t.p')), '22023', 'Enter the UPI ID rent should go to', 'needs a UPI ID');
select throws_ok(format($$ select public.save_pg_details(%L, %L, 'Sunrise', 'Wakad, Pune', null, 'a@okaxis') $$,
  current_setting('t.org'), current_setting('t.p')), '22023', 'Pick the kind of PG', 'needs a type');
select is(public.save_pg_details(current_setting('t.org')::uuid, current_setting('t.p')::uuid,
  'Sunrise Residency', 'Wakad, Pune', 'boys', 'sunrise.wakad@okaxis'), current_setting('t.p')::uuid, 'step 1 saves');
set local role postgres;
select is((select (name, area, city, pg_type, setup_step)::text from public.properties where id = current_setting('t.p')::uuid),
  '("Sunrise Residency",Wakad,Pune,boys,2)', 'details saved, setup moves to step 2');
select is((select upi_id from public.property_settings where property_id = current_setting('t.p')::uuid),
  'sunrise.wakad@okaxis', 'UPI ID saved');

-- ② rules: direct update under owner RLS
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
update public.property_settings set due_day = 10, deposit_months = 1, notice_days = 15, lock_in_months = 6
where property_id = current_setting('t.p')::uuid;
select public.set_setup_step(current_setting('t.p')::uuid, 3::smallint);
set local role postgres;
select is((select (due_day, deposit_months) from public.property_settings where property_id = current_setting('t.p')::uuid)::text,
  '(10,1)', 'rules saved');

-- ③ layout
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select throws_ok(format($$ select public.go_live(%L) $$, current_setting('t.p')), '22023',
  'Add your rooms and beds (step 3)', 'go-live needs beds');
select throws_ok(format($$ select public.setup_layout(%L, '[{"rooms": 31, "beds": 2}]') $$, current_setting('t.p')),
  '22023', 'Each floor has 1 to 30 rooms', 'at most 30 rooms a floor');
select throws_ok(format($$ select public.setup_layout(%L, '[{"rooms": 3, "beds": 7}]') $$, current_setting('t.p')),
  '22023', 'Each room has 1 to 6 beds', 'at most 6 beds a room');
select is(public.setup_layout(current_setting('t.p')::uuid, '[{"rooms": 2, "beds": 1}]'),
  '{"beds": 2, "rooms": 2}'::jsonb, 'a first layout');
select is(public.setup_layout(current_setting('t.p')::uuid,
  '[{"rooms": 3, "beds": 3}, {"rooms": 5, "beds": 2}, {"rooms": 5, "beds": 2}]'),
  '{"beds": 29, "rooms": 13}'::jsonb, 'replacing it before go-live');
set local role postgres;
select is((select count(*)::int from public.beds where property_id = current_setting('t.p')::uuid), 29, 'old layout replaced');
select is((select string_agg(name, ',' order by name) from public.rooms
           where property_id = current_setting('t.p')::uuid and name like 'G%'), 'G01,G02,G03', 'ground floor rooms are G01…');
select ok(exists (select 1 from public.rooms where property_id = current_setting('t.p')::uuid and name = '205'),
  'floor 2 rooms are 201…');
select is((select string_agg(b.label, '' order by b.label) from public.beds b join public.rooms r on r.id = b.room_id
           where r.property_id = current_setting('t.p')::uuid and r.name = 'G01'), 'ABC', 'beds are lettered');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select throws_ok(format($$ select public.set_standard_rents(%L, '[{"beds": 2, "rent": 1000050}]') $$, current_setting('t.p')),
  '22023', 'Enter the rent per bed in whole rupees', 'rents are whole rupees');
select public.set_standard_rents(current_setting('t.p')::uuid, '[{"beds": 2, "rent": 1000000}]');
select throws_ok(format($$ select public.go_live(%L) $$, current_setting('t.p')), '22023',
  'Enter the rent per bed for 3-share rooms (step 3)', 'go-live needs a rent for every room size');
select public.set_standard_rents(current_setting('t.p')::uuid, '[{"beds": 3, "rent": 800000}, {"beds": 1, "rent": 1300000}]');
select public.setup_layout(current_setting('t.p')::uuid, '[{"rooms": 3, "beds": 3}, {"rooms": 5, "beds": 2}]');
set local role postgres;
select is((select string_agg(beds_per_room::text, ',' order by beds_per_room) from public.standard_rents
           where property_id = current_setting('t.p')::uuid), '2,3', 'rents for unused room sizes are dropped');

-- ④ warden + self-managed
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.invite_staff_email(current_setting('t.org')::uuid, 'ward-a@example.com', array[current_setting('t.p')::uuid], 'Ravi');
select public.set_self_managed(current_setting('t.p')::uuid, true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select public.accept_staff_invites();
select throws_ok(format($$ select public.go_live(%L) $$, current_setting('t.p')), '42501', null, 'a warden can''t go live');
select throws_ok(format($$ select public.set_standard_rents(%L, '[{"beds": 2, "rent": 100}]') $$, current_setting('t.p')),
  '42501', null, 'a warden can''t change rents');
select is((select rent from public.standard_rents where property_id = current_setting('t.p')::uuid and beds_per_room = 2),
  1000000::bigint, 'a warden can read the standard rent');
set local role postgres;

-- ⑤ go live
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select lives_ok(format($$ select public.go_live(%L) $$, current_setting('t.p')), 'goes live');
select lives_ok(format($$ select public.go_live(%L) $$, current_setting('t.p')), 'going live twice is fine');
select throws_ok(format($$ select public.setup_layout(%L, '[{"rooms": 1, "beds": 1}]') $$, current_setting('t.p')),
  '55000', null, 'the layout is fixed once live');
set local role postgres;
select is((select (p.live_at is not null, s.billing_mode, p.self_managed)::text
           from public.properties p join public.property_settings s on s.property_id = p.id
           where p.id = current_setting('t.p')::uuid), '(t,calendar,t)', 'live, with calendar months');

-- Another owner sees nothing of it.
select set_config('t.room', (select id::text from public.rooms where property_id = current_setting('t.p')::uuid limit 1), true);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select public.create_owner_account('Bina', 'Lotus', 'Baner, Pune');
select is((select count(*)::int from public.standard_rents where property_id = current_setting('t.p')::uuid), 0,
  'another account can''t read the rents');
select throws_ok(format($$ select public.setup_layout(%L, '[{"rooms": 1, "beds": 1}]') $$, current_setting('t.p')),
  '42501', null, 'or change the layout');
select throws_ok(format($$ insert into public.room_amenities (org_id, property_id, room_id, amenity)
  values (%L, %L, %L, 'AC') $$, current_setting('t.org'), current_setting('t.p'), current_setting('t.room')),
  '42501', null, 'or add amenities');

select * from finish();
rollback;
