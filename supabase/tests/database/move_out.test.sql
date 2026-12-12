-- Notice and move-out settlement (1.17): tenant notice request → owner confirms; settlement
-- uses the deposit for dues and deductions, refunds the rest, is owner-only and happens once.
-- Spec: docs/specs/2026-12-13-move-out/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'owner.a@m.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d3', 'warden@m.test',  now(), 'authenticated', 'authenticated');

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
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
select set_config('t.t1', public.add_tenant(pg_temp.bed('101', 'A'), 'Asha', '+919800000601', null, (public.today_ist() - 90), 900000)::text, true);
select set_config('t.t2', public.add_tenant(pg_temp.bed('101', 'B'), 'Bina', '+919800000602', null, (public.today_ist() - 90), 900000)::text, true);
select set_config('t.tok1', public.tenant_link_token(current_setting('t.t1')::uuid), true);
select public.add_charge(current_setting('t.t1')::uuid, 'Rent', 450000, public.today_ist());
select public.add_charge(current_setting('t.t2')::uuid, 'Rent', 450000, public.today_ist());
set local role postgres;
insert into public.deposit_ledger (org_id, property_id, tenancy_id, kind, amount, note, on_date, created_by)
select current_setting('t.org')::uuid, current_setting('t.p1')::uuid, x.t, 'received', x.a, null, public.today_ist() - 90,
       '00000000-0000-0000-0000-0000000000d1'
from (values (current_setting('t.t1')::uuid, 1000000), (current_setting('t.t2')::uuid, 200000)) x(t, a);
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000d3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000d3';

-- ---------- tenant gives notice ----------
select pg_temp.as_anon();
select throws_ok(format($$ select public.tenant_give_notice(%L, %L) $$, current_setting('t.tok1'), public.today_ist() - 1),
  '22023', 'Pick a leaving date in the next 6 months', 'not in the past');
select lives_ok(format($$ select public.tenant_give_notice(%L, %L) $$, current_setting('t.tok1'), public.today_ist() + 30), 'tenant gives notice');
select is((public.tenant_move_out(current_setting('t.tok1')) ->> 'request_on')::date, public.today_ist() + 30, 'the request is shown');
select lives_ok(format($$ select public.tenant_withdraw_notice(%L) $$, current_setting('t.tok1')), 'tenant can withdraw');
select throws_ok(format($$ select public.tenant_withdraw_notice(%L) $$, current_setting('t.tok1')),
  '22023', 'There is no notice to withdraw', 'nothing left to withdraw');
select lives_ok(format($$ select public.tenant_give_notice(%L, %L) $$, current_setting('t.tok1'), public.today_ist() + 30), 'and give it again');
set local role postgres;

-- ---------- owner confirms (a past date, so the move-out can be settled today) ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select lives_ok(format($$ select public.set_move_out(%L, %L) $$, current_setting('t.t1'), public.today_ist()), 'owner sets the leaving date');
set local role postgres;
select is((select notice_given_on from public.tenancies where id = current_setting('t.t1')::uuid), public.today_ist(),
  'notice counts from the request');
select ok((select notice_request_on is null from public.tenancies where id = current_setting('t.t1')::uuid), 'the request is cleared');
select pg_temp.as_anon();
select throws_ok(format($$ select public.tenant_give_notice(%L, %L) $$, current_setting('t.tok1'), public.today_ist() + 40),
  '22023', 'Your leaving date is already set. Talk to your PG to change it.', 'tenant cannot change a set date');
set local role postgres;

-- ---------- settlement ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select throws_ok(format($$ select public.settle_move_out(%L, '[]', 'upi') $$, current_setting('t.t1')),
  '42501', null, 'warden cannot settle');
select is((select count(*)::int from public.settlements), 0, 'warden sees no settlements');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select throws_ok(format($$ select public.settle_move_out(%L, '[]', 'upi') $$, current_setting('t.t2')),
  '22023', 'Set their leaving date first', 'needs a leaving date');
select throws_ok(format($$ select public.settle_move_out(%L, '[{"description":"Cleaning","amount":50000}]', 'none') $$, current_setting('t.t1')),
  '22023', 'Say how you are giving back the deposit', 'a refund needs a method');
select is((select count(*)::int from public.invoices where tenancy_id = current_setting('t.t1')::uuid), 1, 'a failed settlement leaves nothing behind');
select isnt(public.settle_move_out(current_setting('t.t1')::uuid, '[{"description":"Cleaning","amount":50000}]', 'upi', 'abc123'), null,
  'owner settles');
select results_eq(
  format($$ select held, dues, deductions, from_deposit, refund, still_owed, refund_method, refund_ref from public.settlements where tenancy_id = %L $$, current_setting('t.t1')),
  $$ values (1000000::bigint, 450000::bigint, 50000::bigint, 500000::bigint, 500000::bigint, 0::bigint, 'upi'::text, 'ABC123'::text) $$,
  'deposit ₹10,000 − dues ₹4,500 − cleaning ₹500 = ₹5,000 back');
select is((select due from public.tenancy_balances where tenancy_id = current_setting('t.t1')::uuid), 0::bigint, 'nothing is owed after');
set local role postgres;
select is(public.deposit_held(current_setting('t.t1')::uuid), 0::bigint, 'no deposit is held after');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select throws_ok(format($$ select public.settle_move_out(%L, '[]', 'upi') $$, current_setting('t.t1')),
  '22023', 'This move-out is already settled', 'only once');
select throws_ok(format($$ select public.set_move_out(%L, null) $$, current_setting('t.t1')),
  '22023', 'This move-out is already settled', 'the date is locked after settling');

-- deposit too small: the rest stays owed and there is no refund
select public.set_move_out(current_setting('t.t2')::uuid, public.today_ist());
select public.settle_move_out(current_setting('t.t2')::uuid, '[]', 'upi');
select results_eq(
  format($$ select from_deposit, refund, still_owed, refund_method from public.settlements where tenancy_id = %L $$, current_setting('t.t2')),
  $$ values (200000::bigint, 0::bigint, 250000::bigint, 'none'::text) $$,
  'a small deposit leaves the rest owed');
set local role postgres;

-- ---------- tenant sees the settlement ----------
select pg_temp.as_anon();
select is((public.tenant_move_out(current_setting('t.tok1')) -> 'settlement' ->> 'refund')::bigint, 500000::bigint, 'tenant sees the refund');
select is(jsonb_array_length(public.tenant_move_out(current_setting('t.tok1')) -> 'settlement' -> 'items'), 1, 'and the deductions');
set local role postgres;

select * from finish();
rollback;
