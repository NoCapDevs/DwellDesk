-- Resident page behind sign-in (1.16). Spec: docs/specs/2026-12-20-resident-page/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@m.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'riya@m.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'other@m.test', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
set local role postgres;
update public.properties set live_at = now() where id = current_setting('t.p1')::uuid;
select set_config('t.bA', b.id::text, true) from public.beds b where b.label = 'A' and b.org_id = current_setting('t.org')::uuid;
select set_config('t.bB', b.id::text, true) from public.beds b where b.label = 'B' and b.org_id = current_setting('t.org')::uuid;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select set_config('t.tok', public.create_bed_link(current_setting('t.bA')::uuid, public.today_ist(), 900000, 0), true);
select set_config('t.tok2', public.create_bed_link(current_setting('t.bB')::uuid, public.today_ist() + 5, 900000, 0), true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select set_config('t.t1', public.join_bed(current_setting('t.tok'), 'Riya Sen', '+919800000901', '', '', 'Sunita', 'Mother',
  '+919700000901', 'aadhaar', '2026-12-14', true) ->> 'tenancy_id', true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select set_config('t.t2', public.join_bed(current_setting('t.tok2'), 'Kabir Rao', '+919800000902', '', '', 'Ravi', 'Father',
  '+919700000902', 'pan', '2026-12-14', true) ->> 'tenancy_id', true);
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select results_eq($$ select pg_name, room, bed, current from public.my_stays() $$,
  $$ values ('Koramangala', '101', 'A', true) $$, 'a resident sees their own stay');
select set_config('t.my', public.my_stay_token(current_setting('t.t1')::uuid), true);
select is(length(current_setting('t.my')), 43, 'and gets their page token');
select is(public.my_stay_token(current_setting('t.t1')::uuid), current_setting('t.my'), 'the same token each time');
select is(public.tenant_view(current_setting('t.my')) ->> 'tenant_name', 'Riya Sen', 'the token opens their page');
select throws_ok(format($$ select public.my_stay_token(%L) $$, current_setting('t.t2')), 'P0002', 'Stay not found',
  'not someone else''s stay');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.my_stays()), 0, 'staff have no stays of their own');
select public.cancel_application(current_setting('t.t2')::uuid);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select is((select count(*)::int from public.my_stays()), 0, 'a cancelled booking is not a stay');
select throws_ok(format($$ select public.my_stay_token(%L) $$, current_setting('t.t2')), 'P0002', 'Stay not found',
  'and has no page');
set local role postgres;
select set_config('role', 'anon', true);
select throws_ok($$ select * from public.my_stays() $$, '42501', null, 'visitors cannot ask');
set local role postgres;

select * from finish();
rollback;
