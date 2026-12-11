-- Property setup (roadmap 1.3): settings are owner-only; floors/rooms/beds scoped; bulk add.
begin;
-- Hosted runs log in as a temporary CLI role: act as postgres (as local runs do) and make
-- pgTAP visible. Both are no-ops locally.
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(19);

insert into auth.users (id, phone, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', '919800000001', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', '919800000002', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a1', '919800000003', 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('t.org_a', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org_a')::uuid, 'Koramangala', 'Bengaluru', '5th Block')::text, true);
select set_config('t.p2', public.create_property(current_setting('t.org_a')::uuid, 'HSR', 'Bengaluru', null)::text, true);
select public.invite_staff(current_setting('t.org_a')::uuid, '+919800000003', array[current_setting('t.p1')::uuid]);
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select set_config('t.org_b', public.create_organization('Lotus Hostel')::text, true);
select set_config('t.pb', public.create_property(current_setting('t.org_b')::uuid, 'Andheri', 'Mumbai', null)::text, true);
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.accept_staff_invites();
set local role postgres;

-- ---------- owner A ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');

select is((select count(*)::int from public.property_settings), 2, 'every property gets a settings row');
select lives_ok(
  format($$ update public.property_settings
            set upi_id = 'sunrisepg@okhdfc', payee_name = 'Sunrise PG', billing_mode = 'calendar',
                due_day = 5, late_fee_kind = 'flat', late_fee_amount = 20000, late_fee_grace_days = 3
            where property_id = %L $$, current_setting('t.p1')),
  'owner saves UPI and late-fee settings');
select throws_ok(
  format($$ update public.property_settings set upi_id = 'not a upi' where property_id = %L $$, current_setting('t.p1')),
  '23514', null, 'rejects an invalid UPI ID');
select throws_ok(
  format($$ update public.property_settings set late_fee_amount = 15050 where property_id = %L $$, current_setting('t.p1')),
  '23514', null, 'late fee must be whole rupees');

select is(
  public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1',
    '[{"name":"101","beds":3},{"name":"102","beds":3},{"name":"103","beds":2}]'::jsonb),
  '{"rooms_added": 3, "beds_added": 8, "rooms_skipped": []}'::jsonb,
  'bulk add creates rooms and beds');
select is(
  public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1',
    '[{"name":"103","beds":2},{"name":"104","beds":1}]'::jsonb),
  '{"rooms_added": 1, "beds_added": 1, "rooms_skipped": ["103"]}'::jsonb,
  'existing rooms are skipped, new ones added');
select is((select string_agg(label, ',' order by label) from public.beds b join public.rooms r on r.id = b.room_id where r.name = '101'),
  'A,B,C', 'beds are labelled A, B, C');
select throws_ok(
  format($$ select public.add_rooms_bulk(%L, 'Floor 2', '[{"name":"201","beds":2},{"name":"202","beds":0}]'::jsonb) $$,
    current_setting('t.p1')),
  '22023', null, 'a bad row rejects the whole batch');
select is((select count(*)::int from public.rooms where name = '201'), 0, 'nothing from the failed batch was saved');
select throws_ok(
  format($$ select public.add_rooms_bulk(%L, 'Floor 1', '[{"name":"X1","beds":1}]'::jsonb) $$, current_setting('t.pb')),
  '42501', null, 'owner A cannot add rooms to org B');
select is((select count(*)::int from public.beds where org_id = current_setting('t.org_b')::uuid), 0,
  'owner A sees no beds of org B');
select is((select count(*)::int from public.audit_log where action = 'property.rooms_added'), 2, 'bulk adds are audited');
set local role postgres;

-- ---------- warden (assigned to Koramangala only) ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.property_settings), 0, 'warden cannot read UPI / late-fee settings');
select is((select count(*)::int from public.beds), 9, 'warden sees beds of the assigned building');
select is((select count(*)::int from public.floors where property_id = current_setting('t.p2')::uuid), 0,
  'warden sees no floors of an unassigned building');
select is_empty(
  $$ update public.beds set blocked = true returning id $$, 'warden cannot block beds');
select throws_ok(
  format($$ select public.add_rooms_bulk(%L, 'Floor 9', '[{"name":"901","beds":1}]'::jsonb) $$, current_setting('t.p1')),
  '42501', null, 'warden cannot add rooms');
select throws_ok(
  format($$ select public.create_property(%L, 'Warden PG', 'Pune', null) $$, current_setting('t.org_a')),
  '42501', null, 'warden cannot create a property');
set local role postgres;

-- ---------- owner B ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.property_settings), 1, 'owner B sees only own settings');
set local role postgres;

select * from finish();
rollback;
