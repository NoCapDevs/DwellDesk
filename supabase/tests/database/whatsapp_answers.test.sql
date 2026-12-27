-- WhatsApp task 6: the six answers, and rent owed for wardens.
-- Spec: docs/specs/2026-12-26-wa-task-6-answers/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(38);

-- Local leftovers would be claimed too.
update public.wa_messages set work_status = 'done' where work_status is not null;
delete from vault.secrets where name = 'wa_webhook_key';
select vault.create_secret('test-wa-key-0123456789abcdef0123456789', 'wa_webhook_key');
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner@a.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'warden@a.test', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.k() returns text language sql as $$ select 'test-wa-key-0123456789abcdef0123456789' $$;
create function pg_temp.bed(p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = split_part(p_label, '-', 1) and b.label = split_part(p_label, '-', 2) and b.org_id = current_setting('t.org')::uuid;
$$;

create function pg_temp.tn(n text) returns uuid language sql as $$ select current_setting('t.' || n)::uuid $$;
create function pg_temp.d(n integer) returns date language sql as $$ select public.today_ist() + n $$;
-- One message each, claimed and kept open: every question below is asked with it.
create function pg_temp.say(p_from text, p_id text) returns uuid language plpgsql security definer as $$
begin
  perform public.wa_receive(pg_temp.k(), jsonb_build_array(jsonb_build_object('id', p_id, 'from', p_from, 'kind', 'text', 'body', 'hi')));
  perform public.wa_claim_inbound(pg_temp.k(), 50);
  return (select id from public.wa_messages where wa_message_id = p_id);
end;
$$;
create function pg_temp.ask(p_who text, p_item text, p_tenancy uuid default null, p_room text default null) returns jsonb language sql as $$
  select public.wa_answer(pg_temp.k(), pg_temp.tn('m_' || p_who), p_item, p_tenancy, p_room) -> 'data';
$$;
create function pg_temp.bill(p_t text, p_due date, p_amount bigint) returns void language sql as $$
  select public.add_charge(pg_temp.tn(p_t), 'Rent', p_amount, p_due);
$$;

-- ---------- a PG with every kind of resident ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.org', public.create_organization('Answer PG')::text, true);
select set_config('t.p1', public.create_property(pg_temp.tn('org'), 'Bandra', 'Mumbai', null)::text, true);
select set_config('t.p2', public.create_property(pg_temp.tn('org'), 'Powai', 'Mumbai', null)::text, true);
select public.add_rooms_bulk(pg_temp.tn('p1'), 'Floor 1', '[{"name":"101","beds":3},{"name":"102","beds":3}]'::jsonb);
select public.add_rooms_bulk(pg_temp.tn('p2'), 'Floor 9', '[{"name":"901","beds":1}]'::jsonb);
select set_config('t.late', public.add_tenant(pg_temp.bed('101-A'), 'Late Rao', '+919800000601', null, '2026-09-01', 900000)::text, true);
select set_config('t.part', public.add_tenant(pg_temp.bed('101-B'), 'Part Shah', '+919800000602', null, '2026-09-01', 900000)::text, true);
select set_config('t.ahead', public.add_tenant(pg_temp.bed('101-C'), 'Ahead Das', '+919800000603', null, '2026-09-01', 900000)::text, true);
select set_config('t.gone', public.add_tenant(pg_temp.bed('102-A'), 'Gone Jain', '+919800000604', null, '2026-09-01', 900000)::text, true);
select set_config('t.join', public.add_tenant(pg_temp.bed('102-B'), 'Join Nair', '+919800000605', null, pg_temp.d(3), 900000)::text, true);
select set_config('t.other', public.add_tenant(pg_temp.bed('901-A'), 'Other Pg', '+919800000606', null, '2026-09-01', 900000)::text, true);
select pg_temp.bill('late', pg_temp.d(-12), 950000);
select pg_temp.bill('part', pg_temp.d(-2), 500000);
select pg_temp.bill('part', pg_temp.d(5), 400000);
select public.record_payment(pg_temp.tn('part'), 200000, 'cash', null, public.today_ist());
select pg_temp.bill('ahead', pg_temp.d(-1), 100000);
select public.record_payment(pg_temp.tn('ahead'), 300000, 'cash', null, public.today_ist());
select pg_temp.bill('gone', pg_temp.d(-30), 70000);
select pg_temp.bill('other', pg_temp.d(-3), 1230000);
select pg_temp.as_admin();
update public.bed_assignments set to_date = pg_temp.d(-1) where tenancy_id = pg_temp.tn('gone');
update public.bed_assignments set to_date = pg_temp.d(6) where tenancy_id = pg_temp.tn('part');

insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  select p, pg_temp.tn('org'), true from unnest(array[pg_temp.tn('p1'), pg_temp.tn('p2')]) p
  on conflict (property_id) do update set whatsapp_assistant = true;
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
insert into public.memberships (org_id, user_id, role)
  values (pg_temp.tn('org'), '00000000-0000-0000-0000-0000000000f2', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, pg_temp.tn('p1') from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000f2';
insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-0000000000f2', 'Suresh Patil')
  on conflict (id) do update set full_name = excluded.full_name;
insert into public.wa_identities (user_id, wa_id, linked_at, consent_at, active_property_id) values
  ('00000000-0000-0000-0000-0000000000f1', '919700000601', now(), now(), pg_temp.tn('p1')),
  ('00000000-0000-0000-0000-0000000000f2', '919700000602', now(), now(), pg_temp.tn('p1'));
insert into public.wa_pg_access (org_id, property_id, role, user_id) values
  (pg_temp.tn('org'), pg_temp.tn('p1'), 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (pg_temp.tn('org'), pg_temp.tn('p2'), 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (pg_temp.tn('org'), pg_temp.tn('p1'), 'warden', '00000000-0000-0000-0000-0000000000f2');

-- Warden: one cash entry, a handover of two, and one the owner sent back.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select public.record_payment(pg_temp.tn('late'), 110000, 'cash', null, public.today_ist());
select public.record_cash_handover(pg_temp.tn('p1'), public.today_ist(), jsonb_build_array(
  jsonb_build_object('tenancy_id', pg_temp.tn('late'), 'amount', 220000),
  jsonb_build_object('tenancy_id', pg_temp.tn('part'), 'amount', 330000)), '');
select set_config('t.back', public.record_payment(pg_temp.tn('part'), 440000, 'cash', null, public.today_ist())::text, true);
select public.staff_raise_complaint(pg_temp.tn('late'), 'plumbing', 'Call me on 9800000601');
select public.staff_raise_complaint(pg_temp.tn('part'), 'wifi', 'Slow');
select pg_temp.as_admin();
update public.payments set status = 'rejected', decided_at = now(), decided_by = '00000000-0000-0000-0000-0000000000f1' where id = pg_temp.tn('back');
update public.complaints set created_at = now() - interval '5 days 2 hours' where tenancy_id = pg_temp.tn('late');
update public.complaints set status = 'in_progress' where tenancy_id = pg_temp.tn('part');

select set_config('t.m_owner', pg_temp.say('919700000601', 'q1')::text, true);
select set_config('t.m_warden', pg_temp.say('919700000602', 'q2')::text, true);

-- ---------- rent owed equals what the owner sees ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select results_eq(
  $$ select tenancy_id, due, oldest_due from public.staff_rent_owed(pg_temp.tn('p1')) order by 1 $$,
  $$ select tenancy_id, due, oldest_due from public.tenancy_balances where property_id = pg_temp.tn('p1') and due > 0 order by 1 $$,
  'the same amounts as the owner''s Rent page');
select set_config('t.collected', (select collected from public.rent_month(pg_temp.tn('p1'), public.today_ist()))::text, true);
select set_config('t.total', (select sum(due) from public.tenancy_balances where property_id = pg_temp.tn('p1'))::text, true);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select is((select jsonb_agg(jsonb_build_array(name, room, due, public.today_ist() - oldest_due)) from public.staff_rent_owed(pg_temp.tn('p1'))),
  '[["Late Rao", "101", 950000, 12], ["Part Shah", "101", 700000, 2], ["Gone Jain", null, 70000, 30]]'::jsonb, 'a warden sees each one, largest first');
select throws_ok($$ select * from public.staff_rent_owed(pg_temp.tn('p2')) $$, 'P0002', 'PG not found', 'not another PG');
select throws_ok($$ select * from public.rent_owed(pg_temp.tn('p1')) $$, '42501', null, 'the shared sum is not callable');
select is((select count(*)::int from public.tenancy_balances), 0, 'bills and balances stay closed to wardens');
set local role anon;
select throws_ok($$ select * from public.staff_rent_owed(pg_temp.tn('p1')) $$, '42501', null, 'needs sign-in');
select throws_ok($$ select public.wa_answer('no', null, 'today', null, null) $$, '42501', 'Not allowed', 'answers need the key');

-- ---------- owner ----------
select is(pg_temp.ask('owner', 'rent_due') ->> 'total', current_setting('t.total'), 'the total equals the web');
select is(pg_temp.ask('owner', 'rent_due') ->> 'count', '3', 'three owe; paid ahead does not');
select is(pg_temp.ask('owner', 'rent_due') -> 'rows' -> 0,
  jsonb_build_object('name', 'Late Rao', 'room', '101', 'due', 950000, 'oldest_due', pg_temp.d(-12)), 'the largest first');
select is(pg_temp.ask('owner', 'today'), jsonb_build_object(
  'beds', 6, 'filled', 3, 'complaints', 2, 'old_complaints', 1, 'collected', current_setting('t.collected')::bigint, 'late', 3, 'overdue', 1320000,
  'payments', 3, 'rates', 0, 'notices', 0, 'residents', 0), 'today, for an owner');
select is(pg_temp.ask('owner', 'cash_with_warden'),
  '{"wardens": [{"name": "Suresh Patil", "count": 3, "amount": 660000}]}'::jsonb, 'cash alone and handed over, not what was sent back');

-- ---------- warden ----------
select is(pg_temp.ask('warden', 'rent_due') - 'rows', '{"count": 3}'::jsonb, 'no total');
select is(pg_temp.ask('warden', 'rent_due') -> 'rows', pg_temp.ask('owner', 'rent_due') -> 'rows', 'the same amounts per resident');
select is(pg_temp.ask('warden', 'today'), jsonb_build_object(
  'beds', 6, 'filled', 3, 'complaints', 2, 'old_complaints', 1, 'joining', 1, 'leaving', 1, 'cash_waiting', 3), 'today, with no money in it');
select is(pg_temp.ask('warden', 'cash_with_warden') - 'rows', '{"count": 3}'::jsonb, 'own cash: no sum');
select is((select sum((r ->> 'amount')::bigint) from jsonb_array_elements(pg_temp.ask('warden', 'cash_with_warden') -> 'rows') r), 660000::numeric, 'each entry');

-- ---------- both ----------
select is(pg_temp.ask('owner', 'empty_beds'), '{"total": 2, "leaving": 1, "rooms": 1, "rows": [{"room": "102", "beds": 2, "held": 0}]}'::jsonb, 'empty beds');
select is(pg_temp.ask('owner', 'complaints'), '{"count": 2, "rows": [
  {"room": "101", "category": "plumbing", "fixing": false, "days": 5}, {"room": "101", "category": "wifi", "fixing": true, "days": 0}]}'::jsonb,
  'complaints, oldest first, without the resident''s words');
select is(pg_temp.ask('warden', 'find_resident', pg_temp.tn('late')) -> 'rows' -> 0, jsonb_build_object(
  'name', 'Late Rao', 'room', '101', 'bed', 'A', 'status', 'staying', 'since', '2026-09-01', 'joining_on', null, 'leaving_on', null,
  'due', 950000, 'oldest_due', pg_temp.d(-12), 'complaints', 1), 'one resident; no phone number');
select is((select jsonb_agg(r ->> 'status') from jsonb_array_elements(pg_temp.ask('owner', 'find_resident', null, '102') -> 'rows') r),
  '["empty", "joining", "empty"]'::jsonb, 'a room: who is joining and the empty beds');
select is(pg_temp.ask('owner', 'find_resident', pg_temp.tn('other')), '{"rows": []}'::jsonb, 'nobody from the other PG');
select is(pg_temp.ask('owner', 'find_resident', pg_temp.tn('gone')), '{"rows": []}'::jsonb, 'nor someone who left');
select throws_ok($$ select pg_temp.ask('owner', 'approvals') $$, '22023', 'Unknown answer', 'only the six');

-- ---------- long lists ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.add_rooms_bulk(pg_temp.tn('p1'), 'Floor 2',
  (select jsonb_agg(jsonb_build_object('name', (200 + g)::text, 'beds', 1)) from generate_series(1, 12) g));
select pg_temp.as_admin();
select is(jsonb_array_length(pg_temp.ask('owner', 'empty_beds') -> 'rows'), 10, 'ten rows');
select is(pg_temp.ask('owner', 'empty_beds') ->> 'rooms', '13', 'and how many there are');

-- ---------- two people booked the same bed, one after the other ----------
update public.bed_assignments set to_date = pg_temp.d(30) where tenancy_id = pg_temp.tn('join');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.second', public.add_tenant(pg_temp.bed('102-B'), 'Second Iyer', '+919800000607', null, pg_temp.d(40), 900000)::text, true);
select pg_temp.bill('second', pg_temp.d(40), 60000);
select results_eq(
  $$ select name, room, bed, joining_on from public.bed_people where bed_id = pg_temp.bed('102-B') order by joining_on $$,
  $$ values ('Join Nair', '102', 'B', pg_temp.d(3)), ('Second Iyer', '102', 'B', pg_temp.d(40)) $$, 'both are listed, with their day');
select is((select count(*)::int from public.bed_people where tenancy_id = pg_temp.tn('gone')), 0, 'not someone who left');
select is((select joining_on from public.bed_people where tenancy_id = pg_temp.tn('late')), null, 'no joining day for who lives there');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select is((select room || '-' || bed from public.staff_rent_owed(pg_temp.tn('p1')) where tenancy_id = pg_temp.tn('second')), '102-B',
  'a warden sees the room of the second one, not "Moved out"');
select is((select count(*)::int from public.bed_people where property_id = pg_temp.tn('p2')), 0, 'and nobody of another PG');
set local role anon;
select throws_ok($$ select * from public.bed_people $$, '42501', null, 'who is in which bed needs sign-in');
select pg_temp.as_admin();
select public.staff_raise_complaint(pg_temp.tn('second'), 'furniture', 'No mattress')
  from (select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2')) x;
select pg_temp.as_admin();
select ok(public.wa_people(pg_temp.k(), pg_temp.tn('m_owner')) -> 'people' @> jsonb_build_array(jsonb_build_object(
  'id', pg_temp.tn('second'), 'name', 'Second Iyer', 'room', '102')), 'WhatsApp knows their name');
select is(pg_temp.ask('owner', 'find_resident', pg_temp.tn('second')) -> 'rows', jsonb_build_array(jsonb_build_object(
  'name', 'Second Iyer', 'room', '102', 'bed', 'B', 'status', 'joining', 'since', null, 'joining_on', pg_temp.d(40), 'leaving_on', null,
  'due', 60000, 'oldest_due', pg_temp.d(40), 'complaints', 1)), 'and finds them');
select is((select jsonb_agg(r ->> 'name') from jsonb_array_elements(pg_temp.ask('owner', 'find_resident', null, '102') -> 'rows') r),
  '[null, "Join Nair", "Second Iyer", null]'::jsonb, 'the room lists both, in order');
select is(pg_temp.ask('owner', 'complaints') -> 'rows' -> 2 ->> 'room', '102', 'their complaint has a room');

-- ---------- access ----------
delete from public.wa_pg_access where user_id = '00000000-0000-0000-0000-0000000000f2';
select is(pg_temp.ask('warden', 'rent_due'), null, 'a removed warden gets nothing, even for a message already waiting');
update public.property_settings set whatsapp_assistant = false where property_id = pg_temp.tn('p1');
select is(pg_temp.ask('owner', 'rent_due'), null, 'nor anyone while the PG is switched off');

select * from finish();
rollback;
