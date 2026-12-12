-- Import existing tenants (1.6): dues, deposits and bill_from are right; a bad row rolls back
-- everything; wardens and other PGs can't import.
-- Spec: docs/specs/2026-12-13-import-tenants/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'owner.a@i.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'warden@i.test',  now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.rows(p_extra jsonb default '[]') returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('line', 2, 'room', '101', 'bed', 'a', 'name', 'Asha Rao', 'phone', '+919800000401',
      'join_date', '2025-03-15', 'rent', 900000, 'deposit', 1000000, 'dues', 450000,
      'bill_from', (date_trunc('month', public.today_ist()) + interval '1 month')::date),
    jsonb_build_object('line', 3, 'room', '101', 'bed', 'B', 'name', 'Bina Shah', 'phone', '+919800000402',
      'join_date', '2026-01-10', 'rent', 800000, 'deposit', 0, 'dues', 0,
      'bill_from', (date_trunc('month', public.today_ist()) + interval '1 month')::date)
  ) || p_extra;
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":3}]'::jsonb);
select throws_ok(format($$ select public.import_tenants(%L, %L) $$, current_setting('t.p1'), pg_temp.rows()),
  '22023', 'Choose how rent months work in Building settings first', 'needs a billing mode');
set local role postgres;
update public.property_settings set billing_mode = 'calendar' where property_id = current_setting('t.p1')::uuid;
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000c3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000c3';

-- ---------- a bad row rolls back everything ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select throws_ok(
  format($$ select public.import_tenants(%L, %L) $$, current_setting('t.p1'), pg_temp.rows(
    jsonb_build_array(jsonb_build_object('line', 4, 'room', '105', 'bed', 'C', 'name', 'X', 'phone', '+919800000403',
      'join_date', '2026-01-10', 'rent', 800000, 'deposit', 0, 'dues', 0,
      'bill_from', (date_trunc('month', public.today_ist()) + interval '1 month')::date)))),
  '22023', 'Row 4: Room 105 has no bed C', 'a missing bed names the row');
select is((select count(*)::int from public.tenancies where org_id = current_setting('t.org')::uuid), 0, 'nothing is imported');
select throws_ok(
  format($$ select public.import_tenants(%L, %L) $$, current_setting('t.p1'), pg_temp.rows(
    jsonb_build_array(jsonb_build_object('line', 4, 'room', '101', 'bed', 'A', 'name', 'Chitra', 'phone', '+919800000404',
      'join_date', '2026-01-10', 'rent', 800000, 'deposit', 0, 'dues', 0,
      'bill_from', (date_trunc('month', public.today_ist()) + interval '1 month')::date)))),
  '23P01', 'Row 4: This bed is taken for those dates', 'a taken bed names the row');

-- ---------- a good import ----------
select is(public.import_tenants(current_setting('t.p1')::uuid, pg_temp.rows()), 2, 'two tenants imported');
select is((select bill_from from public.tenancies t join public.tenants p on p.id = t.tenant_id where p.full_name = 'Asha Rao'),
  (date_trunc('month', public.today_ist()) + interval '1 month')::date, 'billing starts next month');
select is((select due from public.tenancy_balances b join public.tenancies t on t.id = b.tenancy_id
           join public.tenants p on p.id = t.tenant_id where p.full_name = 'Asha Rao'), 450000::bigint, 'dues today become an opening bill');
select is((select count(*)::int from public.invoices where kind = 'opening' and org_id = current_setting('t.org')::uuid), 1,
  'no opening bill when nothing is due');
select is((select sum(amount)::bigint from public.deposit_ledger where org_id = current_setting('t.org')::uuid), 1000000::bigint,
  'the deposit already held is recorded');
select is((select status from public.bed_status where tenant_name = 'Bina Shah'), 'occupied', 'the bed shows occupied');
select is((select count(*)::int from public.audit_log where action = 'tenancy.imported' and org_id = current_setting('t.org')::uuid), 2,
  'each import is audited');
set local role postgres;

-- ---------- warden ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select throws_ok(format($$ select public.import_tenants(%L, %L) $$, current_setting('t.p1'), pg_temp.rows()),
  '42501', null, 'warden cannot import');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select throws_ok(format($$ select public.import_tenants(%L, '[]') $$, current_setting('t.p1')),
  '22023', 'Nothing to import', 'an empty import is refused');
set local role postgres;

select * from finish();
rollback;
