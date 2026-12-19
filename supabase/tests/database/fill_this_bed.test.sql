-- Fill this bed (1.10). Spec: docs/specs/2026-12-20-fill-this-bed/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

select is((select relforcerowsecurity from pg_class where oid = 'public.bed_alerts'::regclass), true, 'bed_alerts RLS forced');
select is((select relforcerowsecurity from pg_class where oid = 'public.referral_asks'::regclass), true, 'referral_asks RLS forced');

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'owner@f.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'riya@f.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'warden@f.test', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
set local role postgres;
update public.properties set live_at = now() where id = current_setting('t.p1')::uuid;
insert into public.standard_rents (org_id, property_id, beds_per_room, rent)
values (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 2, 900000);
select set_config('t.bA', b.id::text, true) from public.beds b where b.label = 'A' and b.property_id = current_setting('t.p1')::uuid;
-- A warden of this PG.
insert into public.memberships (org_id, user_id, role, status)
values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000c3', 'warden', 'active');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select set_config('t.link', public.create_bed_link(current_setting('t.bA')::uuid, public.today_ist(), 900000, 0), true);
select set_config('t.qr', public.enquiry_token(current_setting('t.p1')::uuid), true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select set_config('t.t1', public.join_bed(current_setting('t.link'), 'Riya Sen', '+919800000701', '', '', 'Sunita', 'Mother',
  '+919700000701', 'aadhaar', '2026-12-14', true) ->> 'tenancy_id', true);
set local role postgres;

-- Three enquiries: opted in for a 2-share, opted in for Any, not opted in.
select set_config('role', 'anon', true);
select public.submit_enquiry(current_setting('t.qr'), 'Neha', '+919800000711', 2::smallint, date_trunc('month', public.today_ist())::date, 'evening', true);
select public.submit_enquiry(current_setting('t.qr'), 'Kabir', '+919800000712', null, date_trunc('month', public.today_ist())::date, 'morning', true);
select public.submit_enquiry(current_setting('t.qr'), 'Arjun', '+919800000713', 2::smallint, date_trunc('month', public.today_ist())::date, 'morning', false);
set local role postgres;
select set_config('t.eN', (select id::text from public.enquiries where full_name = 'Neha'), true);
select set_config('t.eA', (select id::text from public.enquiries where full_name = 'Arjun'), true);

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select is(public.fill_bed_view(current_setting('t.bA')::uuid) ->> 'opening', 'false', 'not opening before a last day is set');
select throws_ok(format($$ select public.note_bed_alert(%L, %L) $$, current_setting('t.bA'), current_setting('t.eN')),
  '22023', 'This bed is not opening', 'no alerts for a bed that is not opening');
select public.set_move_out(current_setting('t.t1')::uuid, public.today_ist() + 10);
select is(public.fill_bed_view(current_setting('t.bA')::uuid) ->> 'opens_on', (public.today_ist() + 11)::text,
  'opens the day after the last day');
select is(public.fill_bed_view(current_setting('t.bA')::uuid) ->> 'rent', '900000', 'with the standard rent');
select is((select array_agg(m ->> 'name' order by m ->> 'name') from jsonb_array_elements(public.fill_bed_view(current_setting('t.bA')::uuid) -> 'matches') m),
  array['Kabir', 'Neha'], 'only opted-in enquiries that fit the room');
select throws_ok(format($$ select public.note_bed_alert(%L, %L) $$, current_setting('t.bA'), current_setting('t.eA')),
  '22023', 'Only people who asked for bed alerts can be messaged', 'never message someone who did not opt in');
select lives_ok(format($$ select public.note_bed_alert(%L, %L) $$, current_setting('t.bA'), current_setting('t.eN')), 'logs a sent alert');
select lives_ok(format($$ select public.note_bed_alert(%L, %L) $$, current_setting('t.bA'), current_setting('t.eN')), 'twice is fine');
select is((select count(*)::int from public.bed_alerts), 1, 'logged once');
select ok((select m ->> 'sent_at' from jsonb_array_elements(public.fill_bed_view(current_setting('t.bA')::uuid) -> 'matches') m
           where m ->> 'name' = 'Neha') is not null, 'the match shows sent');
select lives_ok(format($$ select public.note_referral_ask(%L, 100000) $$, current_setting('t.bA')), 'a referral ask with ₹1,000 off');
select is(public.fill_bed_view(current_setting('t.bA')::uuid) -> 'asks' -> 0 ->> 'reward', '100000', 'recorded');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select throws_ok(format($$ select public.fill_bed_view(%L) $$, current_setting('t.bA')), 'P0002', 'Bed not found',
  'wardens do not send marketing messages');
select is((select count(*)::int from public.bed_alerts), 0, 'or see the log');
set local role postgres;

select * from finish();
rollback;
