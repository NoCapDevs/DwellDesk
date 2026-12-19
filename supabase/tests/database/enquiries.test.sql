-- Desk QR enquiries (1.9). Spec: docs/specs/2026-12-20-desk-qr-enquiries/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(25);

select is((select relforcerowsecurity from pg_class where oid = 'public.enquiries'::regclass), true, 'RLS forced');

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'owner@q.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'riya@q.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b3', 'other@q.test', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2},{"name":"102","beds":3}]'::jsonb);
set local role postgres;
insert into public.standard_rents (org_id, property_id, beds_per_room, rent)
values (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 2, 900000),
       (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 3, 700000);
select set_config('t.bA', b.id::text, true) from public.beds b join public.rooms r on r.id = b.room_id
 where r.name = '101' and b.label = 'A' and b.property_id = current_setting('t.p1')::uuid;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select set_config('t.tok', public.enquiry_token(current_setting('t.p1')::uuid), true);
select is(length(current_setting('t.tok')), 22, 'staff get the PG''s enquiry token');
select is(public.enquiry_token(current_setting('t.p1')::uuid), current_setting('t.tok'), 'the same token each time');
set local role postgres;

select set_config('role', 'anon', true);
select is(public.enquiry_view(current_setting('t.tok')), null, 'no page before the PG is live');
set local role postgres;
update public.properties set live_at = now() where id = current_setting('t.p1')::uuid;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select set_config('t.link', public.create_bed_link(current_setting('t.bA')::uuid, public.today_ist(), 900000, 0), true);
set local role postgres;
insert into public.room_amenities (org_id, property_id, room_id, amenity)
select r.org_id, r.property_id, r.id, 'AC' from public.rooms r where r.name = '101' and r.property_id = current_setting('t.p1')::uuid;

select set_config('role', 'anon', true);
select is(public.enquiry_view(current_setting('t.tok')) ->> 'pg_name', 'Koramangala', 'visitors see the PG');
select is(public.enquiry_view(current_setting('t.tok')) -> 'types' -> 0 ->> 'beds', '2', 'room types by beds');
select is(public.enquiry_view(current_setting('t.tok')) -> 'types' -> 0 ->> 'free_now', '1', 'a held bed is not free');
select is(public.enquiry_view(current_setting('t.tok')) -> 'types' -> 0 ->> 'rent', '900000', 'with the standard rent');
select is(public.enquiry_view(current_setting('t.tok')) -> 'types' -> 0 -> 'amenities', '["AC"]'::jsonb, 'and amenities');
select is(public.enquiry_view(current_setting('t.tok')) -> 'types' -> 1 ->> 'free_now', '3', 'the 3-share is all free');
select is(public.enquiry_view('x'), null, 'a bad token shows nothing');

select lives_ok(format($$ select public.submit_enquiry(%L, 'Riya Sen', '+919800000801', 2::smallint,
  date_trunc('month', public.today_ist())::date, 'evening', true) $$, current_setting('t.tok')),
  'a visitor sends an enquiry');
select throws_ok(format($$ select public.submit_enquiry(%L, 'Kabir', '12345', null, date_trunc('month', public.today_ist())::date,
  'morning', false) $$, current_setting('t.tok')), '22023', 'Enter a 10-digit Indian mobile number', 'mobile checked');
select throws_ok(format($$ select public.submit_enquiry(%L, 'Kabir', '+919800000802', null,
  (date_trunc('month', public.today_ist()) + interval '6 months')::date, 'morning', false) $$, current_setting('t.tok')),
  '22023', 'Pick the month you want to move in', 'month within the next six');
select throws_ok($$ select * from public.enquiries $$, '42501', null, 'visitors cannot read enquiries');
select lives_ok(format($$ select public.submit_enquiry(%L, 'Riya S', '+919800000801', null,
  date_trunc('month', public.today_ist())::date, 'morning', true) $$, current_setting('t.tok')), 'the same mobile again');
set local role postgres;

select is((select count(*)::int from public.enquiries where property_id = current_setting('t.p1')::uuid), 1, 'updates the open enquiry, no duplicate');
select is((select opt_in_wording from public.enquiries where property_id = current_setting('t.p1')::uuid),
  'Send me WhatsApp messages when a bed opens at Koramangala. I can stop them any time.', 'opt-in wording stored');
select ok((select opt_in_at is not null from public.enquiries where property_id = current_setting('t.p1')::uuid), 'with its time');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
select is((select count(*)::int from public.enquiries where property_id = current_setting('t.p1')::uuid), 0, 'other accounts see nothing');
select throws_ok(format($$ select public.set_enquiry_status(%L, 'visited') $$, (select id from public.enquiries where property_id = current_setting('t.p1')::uuid)),
  'P0002', 'Enquiry not found', 'or change them');
set local role postgres;
select set_config('t.e', (select id::text from public.enquiries where property_id = current_setting('t.p1')::uuid), true);

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select throws_ok(format($$ select public.set_enquiry_status(%L, 'visit_fixed') $$, current_setting('t.e')),
  '22023', 'Pick a visit date in the next 60 days', 'a visit needs a date');
select public.set_enquiry_status(current_setting('t.e')::uuid, 'visit_fixed', public.today_ist() + 1);
select public.set_enquiry_status(current_setting('t.e')::uuid, 'visited');
select public.attach_enquiry_link(current_setting('t.e')::uuid, current_setting('t.link'));
select is((select status::text from public.enquiries where property_id = current_setting('t.p1')::uuid), 'link_sent', 'a joining link from the enquiry');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select public.join_bed(current_setting('t.link'), 'Riya Sen', '+919800000801', '', '', 'Sunita', 'Mother',
  '+919700000801', 'aadhaar', '2026-12-14', true);
set local role postgres;
select is((select status::text from public.enquiries where property_id = current_setting('t.p1')::uuid), 'moved_in', 'moved in when the link is used');

-- Spam guard: 30 new enquiries an hour per PG.
insert into public.enquiries (org_id, property_id, full_name, phone, move_in_month, visit_time)
select current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 'X', '+9198000009' || lpad(g::text, 2, '0'),
       date_trunc('month', public.today_ist())::date, 'morning'
from generate_series(1, 29) g;
select set_config('role', 'anon', true);
select throws_ok(format($$ select public.submit_enquiry(%L, 'Late', '+919811111111', null,
  date_trunc('month', public.today_ist())::date, 'morning', false) $$, current_setting('t.tok')),
  '55000', null, 'too many in an hour');
set local role postgres;

select * from finish();
rollback;
