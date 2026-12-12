-- Rent bills and payments (1.11, 1.12): idempotent bills, oldest-first balances, late fees,
-- cancellations, payment confirmation, UPI reference once, warden scope, org isolation.
-- Spec: docs/specs/2026-12-13-rent-and-payments/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(38);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner.a@m.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'owner.b@m.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e3', 'warden@m.test',  now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.bed(p_room text, p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = p_room and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;
create function pg_temp.due(p_tenancy text) returns bigint language sql as $$
  select due from public.tenancy_balances where tenancy_id = current_setting(p_tenancy)::uuid;
$$;
create function pg_temp.lines(p_from date, p_to date, p_rent bigint) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('kind', 'rent', 'description', 'Rent',
    'from', p_from, 'to', p_to, 'amount', p_rent));
$$;

-- ---------- fixtures ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select set_config('t.p2', public.create_property(current_setting('t.org')::uuid, 'HSR', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
select public.add_rooms_bulk(current_setting('t.p2')::uuid, 'Floor 2', '[{"name":"201","beds":1}]'::jsonb);
select set_config('t.t1', public.add_tenant(pg_temp.bed('101', 'A'), 'Asha Rao', '+919800000201', null, '2026-11-01', 900000)::text, true);
select set_config('t.t2', public.add_tenant(pg_temp.bed('101', 'B'), 'Bina Shah', '+919800000202', null, '2026-11-01', 800000)::text, true);
select set_config('t.t3', public.add_tenant(pg_temp.bed('201', 'A'), 'Chitra', '+919800000203', null, '2026-11-01', 700000)::text, true);
set local role postgres;

insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000e3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000e3';

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select public.create_organization('Lotus Hostel');
set local role postgres;

-- ---------- bills ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.nov', public.create_rent_invoice(current_setting('t.t1')::uuid, '2026-11-01', '2026-11-30', '2026-11-05',
  pg_temp.lines('2026-11-01', '2026-11-30', 900000))::text, true);
select ok(current_setting('t.nov') <> '', 'owner creates a rent bill');
select is(public.create_rent_invoice(current_setting('t.t1')::uuid, '2026-11-01', '2026-11-30', '2026-11-05',
  pg_temp.lines('2026-11-01', '2026-11-30', 900000)), null, 'creating the same period again does nothing');
select is((select count(*)::int from public.invoices where tenancy_id = current_setting('t.t1')::uuid), 1, 'still one bill');
select set_config('t.dec', public.create_rent_invoice(current_setting('t.t1')::uuid, '2026-12-01', '2026-12-31', '2026-12-05',
  pg_temp.lines('2026-12-01', '2026-12-31', 900000))::text, true);
select is(pg_temp.due('t.t1'), 1800000::bigint, 'due is the sum of the bills');

select throws_ok(
  format($$ select public.create_rent_invoice(%L, '2027-01-01', '2027-01-31', '2027-01-05', %L) $$,
    current_setting('t.t1'), pg_temp.lines('2026-12-25', '2027-01-31', 900000)),
  '22023', 'A line falls outside the bill''s period', 'lines must be inside the period');
select throws_ok(
  format($$ select public.create_rent_invoice(%L, '2027-01-01', '2027-01-31', '2027-01-05', %L) $$,
    current_setting('t.t1'), pg_temp.lines('2027-01-01', '2027-01-31', 900050)),
  '22023', 'Enter each amount in whole rupees', 'line amounts are whole rupees');

-- ---------- payments, oldest bill first ----------
select set_config('t.pay1', public.record_payment(current_setting('t.t1')::uuid, 1000000, 'upi', ' 4123 4567 8901 ', '2026-11-04')::text, true);
select is((select status::text from public.payments where id = current_setting('t.pay1')::uuid), 'confirmed', 'owner''s own entry counts at once');
select is((select upi_ref from public.payments where id = current_setting('t.pay1')::uuid), '412345678901', 'UPI reference is stored without spaces');
select is((select paid_amount from public.invoice_balances where id = current_setting('t.nov')::uuid), 900000::bigint, 'November is paid first');
select is((select paid_amount from public.invoice_balances where id = current_setting('t.dec')::uuid), 100000::bigint, 'the rest goes to December');
select is(pg_temp.due('t.t1'), 800000::bigint, 'due goes down');
select throws_ok(
  format($$ select public.record_payment(%L, 500000, 'upi', '412345678901', '2026-12-04') $$, current_setting('t.t2')),
  '23505', 'This UPI reference number is already recorded', 'a UPI reference can''t be used twice');
select throws_ok(
  format($$ select public.record_payment(%L, 500000, 'upi', '12', '2026-12-04') $$, current_setting('t.t2')),
  '22023', null, 'a too-short UPI reference is refused');
select throws_ok(
  format($$ select public.record_payment(%L, 500000, 'cash', null, public.today_ist() + 1) $$, current_setting('t.t2')),
  '22023', 'The payment date can''t be in the future', 'no future payment dates');

-- ---------- late fee ----------
select set_config('t.fee', public.add_late_fee(current_setting('t.dec')::uuid, 20000, '2026-12-10')::text, true);
select ok(current_setting('t.fee') <> '', 'late fee added after the due date');
select is(public.add_late_fee(current_setting('t.dec')::uuid, 20000, '2026-12-10'), null, 'same day again does nothing');
select throws_ok(
  format($$ select public.add_late_fee(%L, 20000, '2026-12-05') $$, current_setting('t.dec')),
  '22023', 'A late fee starts after the due date', 'no late fee on the due date');
select is(pg_temp.due('t.t1'), 820000::bigint, 'late fee is owed');

-- ---------- cancel a charge ----------
select public.cancel_line(current_setting('t.fee')::uuid, 'First time, waived');
select is(pg_temp.due('t.t1'), 800000::bigint, 'cancelling the fee removes it from what is due');
select is((select count(*)::int from public.invoice_lines where invoice_id = current_setting('t.dec')::uuid), 3,
  'the fee line stays; a credit line is added');
select throws_ok(
  format($$ select public.cancel_line(%L, 'again') $$, current_setting('t.fee')),
  '23505', 'This charge is already cancelled', 'a charge is cancelled only once');

-- ---------- one-off charge and advance ----------
select public.add_charge(current_setting('t.t2')::uuid, 'Key replacement', 50000, '2026-12-10');
select public.record_payment(current_setting('t.t2')::uuid, 80000, 'cash', null, '2026-12-08');
select is((select advance from public.tenancy_balances where tenancy_id = current_setting('t.t2')::uuid), 30000::bigint,
  'extra money shows as advance');
select is(pg_temp.due('t.t2'), 0::bigint, 'nothing due when paid ahead');

-- ---------- warden ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select set_config('t.cash', public.record_payment(current_setting('t.t1')::uuid, 300000, 'cash', null, '2026-12-11', 'Paid at the desk')::text, true);
select is((select status::text from public.payments where id = current_setting('t.cash')::uuid), 'pending', 'warden entry waits for the owner');
select is((select count(*)::int from public.payments), 1, 'warden sees only their own entries');
select is((select count(*)::int from public.invoices) + (select count(*)::int from public.invoice_lines)
  + (select count(*)::int from public.tenancy_balances) + (select count(*)::int from public.invoice_balances), 0,
  'warden sees no bills or balances');
select throws_ok(
  format($$ select public.decide_payment(%L, true) $$, current_setting('t.cash')),
  '42501', null, 'warden cannot confirm, even their own entry');
select throws_ok(
  format($$ select public.record_payment(%L, 100000, 'cash', null, '2026-12-11') $$, current_setting('t.t3')),
  'P0002', 'Tenant not found', 'warden cannot record for another building');
select throws_ok(
  format($$ select public.add_charge(%L, 'x', 10000, '2026-12-11') $$, current_setting('t.t1')),
  '42501', null, 'warden cannot add charges');
set local role postgres;

-- ---------- owner decides ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select is(pg_temp.due('t.t1'), 800000::bigint, 'nothing counts until the owner confirms');
select public.decide_payment(current_setting('t.cash')::uuid, true);
select is(pg_temp.due('t.t1'), 500000::bigint, 'confirmed cash reduces what is due');
select throws_ok(
  format($$ select public.decide_payment(%L, true) $$, current_setting('t.cash')),
  '22023', 'This payment is already decided', 'cannot confirm twice');
select public.decide_payment(current_setting('t.pay1')::uuid, false, 'Not in the bank statement');
select is(pg_temp.due('t.t1'), 1500000::bigint, 'money that didn''t come is taken back out');
select ok(public.record_payment(current_setting('t.t2')::uuid, 100000, 'upi', '412345678901', '2026-12-12') is not null,
  'a rejected payment''s UPI reference can be used again');
set local role postgres;

-- ---------- isolation and no direct writes ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select is((select count(*)::int from public.invoices) + (select count(*)::int from public.payments)
  + (select count(*)::int from public.tenancy_balances), 0, 'another PG sees nothing');
select throws_ok(
  format($$ select public.record_payment(%L, 100000, 'cash', null, '2026-12-11') $$, current_setting('t.t1')),
  'P0002', 'Tenant not found', 'another PG cannot record payments here');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok(
  format($$ update public.payments set amount = 1 where id = %L $$, current_setting('t.cash')),
  '42501', null, 'payments cannot be edited directly');
select throws_ok(
  format($$ delete from public.invoice_lines where invoice_id = %L $$, current_setting('t.nov')),
  '42501', null, 'bill lines cannot be deleted');
set local role postgres;

select * from finish();
rollback;
