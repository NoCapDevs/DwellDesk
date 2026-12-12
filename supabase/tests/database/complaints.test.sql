-- Complaints (1.16): tenant raises and sees only their own; reopen within 3 days; warden scope;
-- isolation; history. Spec: docs/specs/2026-12-13-complaints/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'owner.a@c.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'owner.b@c.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b3', 'warden@c.test',  now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
$$;
create function pg_temp.bed(p_room text, p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = p_room and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select set_config('t.p2', public.create_property(current_setting('t.org')::uuid, 'HSR', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
select public.add_rooms_bulk(current_setting('t.p2')::uuid, 'Floor 2', '[{"name":"201","beds":1}]'::jsonb);
select set_config('t.t1', public.add_tenant(pg_temp.bed('101', 'A'), 'Asha', '+919800000501', null, '2026-11-01', 900000)::text, true);
select set_config('t.t2', public.add_tenant(pg_temp.bed('101', 'B'), 'Bina', '+919800000502', null, '2026-11-01', 900000)::text, true);
select set_config('t.t3', public.add_tenant(pg_temp.bed('201', 'A'), 'Chitra', '+919800000503', null, '2026-11-01', 900000)::text, true);
select set_config('t.tok1', public.tenant_link_token(current_setting('t.t1')::uuid), true);
select set_config('t.tok2', public.tenant_link_token(current_setting('t.t2')::uuid), true);
set local role postgres;
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000b3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000b3';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select public.create_organization('Lotus Hostel');
set local role postgres;

-- ---------- tenant ----------
select pg_temp.as_anon();
select set_config('t.c1', public.tenant_raise_complaint(current_setting('t.tok1'), 'plumbing', '  Tap leaking in bathroom ')::text, true);
select ok(current_setting('t.c1') <> '', 'tenant raises a complaint');
select is(jsonb_array_length(public.tenant_complaints(current_setting('t.tok1'))), 1, 'tenant sees it');
select is(jsonb_array_length(public.tenant_complaints(current_setting('t.tok2'))), 0, 'another tenant does not');
select is(public.tenant_complaints(current_setting('t.tok1')) -> 0 ->> 'note', 'Tap leaking in bathroom', 'note is trimmed');
select throws_ok(format($$ select public.tenant_raise_complaint(%L, 'wifi', '   ') $$, current_setting('t.tok1')),
  '22023', 'Say what is wrong', 'an empty note is refused');
select throws_ok(format($$ select public.tenant_reopen_complaint(%L, %L, 'still') $$, current_setting('t.tok2'), current_setting('t.c1')),
  'P0002', 'Complaint not found', 'cannot reopen someone else''s');
select throws_ok(format($$ select public.tenant_reopen_complaint(%L, %L, 'still') $$, current_setting('t.tok1'), current_setting('t.c1')),
  '22023', 'This complaint is still open', 'cannot reopen an open complaint');
select throws_ok('select count(*) from public.complaints', '42501', null, 'anon cannot read complaints');
set local role postgres;

-- ---------- warden ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
select is((select count(*)::int from public.complaints), 1, 'warden sees complaints in their building');
select lives_ok(format($$ select public.update_complaint(%L, 'in_progress') $$, current_setting('t.c1')), 'warden starts work');
select throws_ok(format($$ select public.update_complaint(%L, 'fixed') $$, current_setting('t.c1')),
  '22023', 'Say what was done', 'fixing needs a note');
select lives_ok(format($$ select public.update_complaint(%L, 'fixed', 'Washer replaced') $$, current_setting('t.c1')), 'warden marks it fixed');
select throws_ok(format($$ select public.staff_raise_complaint(%L, 'wifi', 'Slow') $$, current_setting('t.t3')),
  'P0002', 'Tenant not found', 'warden cannot log for another building');
select ok(public.staff_raise_complaint(current_setting('t.t2')::uuid, 'wifi', 'Wi-Fi down in 101') is not null, 'warden logs one for a tenant');
set local role postgres;

-- ---------- tenant reopens ----------
select pg_temp.as_anon();
select is(public.tenant_complaints(current_setting('t.tok1')) -> 0 ->> 'staff_note', 'Washer replaced', 'tenant sees what was done');
select lives_ok(format($$ select public.tenant_reopen_complaint(%L, %L, 'Still dripping') $$, current_setting('t.tok1'), current_setting('t.c1')),
  'tenant reopens within 3 days');
set local role postgres;
update public.complaints set status = 'fixed', fixed_at = now() - interval '4 days' where id = current_setting('t.c1')::uuid;
select pg_temp.as_anon();
select throws_ok(format($$ select public.tenant_reopen_complaint(%L, %L, 'again') $$, current_setting('t.tok1'), current_setting('t.c1')),
  '22023', 'It was fixed more than 3 days ago. Please raise a new complaint.', 'not after 3 days');
set local role postgres;
select is((select count(*)::int from public.complaint_updates where complaint_id = current_setting('t.c1')::uuid), 4,
  'every change is in the history');

-- ---------- isolation ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select is((select count(*)::int from public.complaints) + (select count(*)::int from public.complaint_updates), 0, 'another PG sees nothing');
select throws_ok(format($$ select public.update_complaint(%L, 'open') $$, current_setting('t.c1')),
  'P0002', 'Complaint not found', 'another PG cannot change it');
set local role postgres;

select * from finish();
rollback;
