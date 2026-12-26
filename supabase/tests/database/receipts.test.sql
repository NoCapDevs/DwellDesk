-- Receipts (1.13): numbering per building, every confirm path, not deposit, insert-only,
-- cancelled, access. Spec: docs/specs/2026-12-15-receipts/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(21);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'owner.a@r.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d2', 'owner.b@r.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d3', 'warden@r.test',  now(), 'authenticated', 'authenticated');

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

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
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
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000d3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000d3';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select public.create_organization('Lotus Hostel');
set local role postgres;

-- ---------- tenant ----------
create function pg_temp.receipt(p_payment uuid) returns int language sql as $$
  select number from public.receipts where payment_id = p_payment;
$$;

-- ---------- every confirm path gets the next number ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select set_config('t.cash', public.record_payment(current_setting('t.t1')::uuid, 500000, 'cash', null, public.today_ist())::text, true);
set local role postgres;
select is(pg_temp.receipt(current_setting('t.cash')::uuid), 1, 'cash the owner records: R-1');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select set_config('t.wcash', public.record_payment(current_setting('t.t2')::uuid, 200000, 'cash', null, public.today_ist())::text, true);
set local role postgres;
select is(pg_temp.receipt(current_setting('t.wcash')::uuid), null, 'a warden''s entry has no receipt while it waits');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.decide_payment(current_setting('t.wcash')::uuid, true);
set local role postgres;
select is(pg_temp.receipt(current_setting('t.wcash')::uuid), 2, 'confirmed by the owner: R-2');

select pg_temp.as_anon();
select set_config('t.upi', public.tenant_submit_payment(current_setting('t.tok1'), 300000, '123456789012', public.today_ist())::text, true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.decide_payment(current_setting('t.upi')::uuid, true);
select set_config('t.other', public.record_payment(current_setting('t.t3')::uuid, 100000, 'cash', null, public.today_ist())::text, true);
set local role postgres;
select is(pg_temp.receipt(current_setting('t.upi')::uuid), 3, 'a tenant''s UPI payment once confirmed: R-3');
select is(pg_temp.receipt(current_setting('t.other')::uuid), 1, 'numbers run per building');

select set_config('t.deposit', gen_random_uuid()::text, true);
insert into public.payments (id, org_id, property_id, tenancy_id, amount, method, paid_on, status, recorded_role, decided_at)
values (current_setting('t.deposit')::uuid, current_setting('t.org')::uuid, current_setting('t.p1')::uuid, current_setting('t.t2')::uuid, 100000, 'deposit',
        public.today_ist(), 'confirmed', 'owner', now());
select is((select count(*)::int from public.receipts r join public.payments p on p.id = r.payment_id where p.method = 'deposit'), 0,
  'money taken from the deposit gets no receipt');

-- ---------- cancelled, never renumbered ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.decide_payment(current_setting('t.cash')::uuid, false, 'Note was fake');
select is((public.receipt_view(current_setting('t.cash')::uuid)) ->> 'cancelled', 'true', 'marked not received: the receipt shows cancelled');
select is((public.receipt_view(current_setting('t.cash')::uuid) ->> 'number')::int, 1, 'and keeps its number');
select throws_ok(format($$ select public.decide_payment(%L, false, 'x') $$, current_setting('t.deposit')), '22023',
  'Money taken from the deposit at move-out can''t be undone', 'the settlement counts on deposit money');
select set_config('t.next', public.record_payment(current_setting('t.t1')::uuid, 500000, 'cash', null, public.today_ist())::text, true);
set local role postgres;
select is(pg_temp.receipt(current_setting('t.next')::uuid), 4, 'the next one is R-4, nothing reused');

-- ---------- insert-only ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select throws_ok(format($$ update public.receipts set number = 9 where payment_id = %L $$, current_setting('t.next')), '42501', null, 'nobody can change a receipt');
select throws_ok(format($$ delete from public.receipts where payment_id = %L $$, current_setting('t.next')), '42501', null, 'or delete one');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name = 'receipts'
  and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT'), 0, 'only read access is granted (no write, no TRUNCATE)');
select throws_ok($$ insert into public.receipts (org_id, property_id, payment_id, number) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 99) $$,
  '42501', null, 'or make one up');
set local role postgres;

-- ---------- who can see ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select is(public.receipt_view(current_setting('t.upi')::uuid) ->> 'tenant_name', 'Asha', 'the owner opens a receipt');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select is((select count(*)::int from public.receipts) + coalesce((select 1 from (select public.receipt_view(current_setting('t.upi')::uuid) v) x where v is not null), 0), 0,
  'a warden sees no receipts');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select is(public.receipt_view(current_setting('t.upi')::uuid), null, 'another org sees nothing');
set local role postgres;
select pg_temp.as_anon();
select results_eq(
  format($$ select (public.receipt_view(%L, %L) ->> 'number')::int, public.receipt_view(%L, %L) ->> 'room' $$,
         current_setting('t.upi'), current_setting('t.tok1'), current_setting('t.upi'), current_setting('t.tok1')),
  $$ values (3, '101') $$, 'the tenant opens their receipt by their link');
select is(public.receipt_view(current_setting('t.upi')::uuid, current_setting('t.tok2')), null, 'not with another tenant''s link');
select is(public.receipt_view(current_setting('t.upi')::uuid), null, 'not without a link');
select is((select count(*)::int from public.tenant_receipt_numbers(current_setting('t.tok1'))), 3, 'their page lists their 3 receipts');
set local role postgres;

select * from finish();
rollback;
