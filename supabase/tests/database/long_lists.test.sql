-- Long lists: what Rent, home and the bills download read is one value, so nothing is cut off after 1,000 rows.
-- Spec: docs/specs/2026-12-27-long-lists/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(30);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@long.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'warden@long.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'other@long.test',  now(), 'authenticated', 'authenticated');
update public.profiles set full_name = 'Suresh Kumar' where id = '00000000-0000-0000-0000-0000000000a2';

create function pg_temp.as_user(n text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.tn(n text) returns uuid language sql as $$ select current_setting('t.' || n)::uuid $$;
create function pg_temp.put(n text, v text) returns void language sql as $$ select set_config('t.' || n, v, true) $$;
create function pg_temp.d(n integer) returns date language sql as $$ select public.today_ist() + n $$;
create function pg_temp.stay(n text, p_bed text) returns void language sql as $$
  select pg_temp.put(n, public.add_tenant((select b.id from public.beds b where b.label = p_bed and b.property_id = pg_temp.tn('p1')),
    'Resident ' || n, '+91980000' || lpad((abs(hashtext(n)) % 10000)::text, 4, '0'), null, '2026-01-01', 900000)::text);
$$;
-- A rent bill; each has its own month.
create function pg_temp.rent(n text, p_month date, p_due date, p_amount bigint) returns uuid language sql as $$
  select public.create_rent_invoice(pg_temp.tn(n), p_month, (p_month + interval '1 month - 1 day')::date, p_due,
    jsonb_build_array(jsonb_build_object('kind', 'rent', 'description', 'Rent', 'from', p_month, 'to', (p_month + interval '1 month - 1 day')::date, 'amount', p_amount)));
$$;
create function pg_temp.view(p text) returns jsonb language sql as $$ select public.rent_view(pg_temp.tn(p)) $$;
create function pg_temp.person(p text, n text) returns jsonb language sql as $$
  select x from jsonb_array_elements(pg_temp.view(p) -> 'people') x where x ->> 'id' = pg_temp.tn(n)::text;
$$;
-- Residents whose balance isn't the one the balance view gives.
create function pg_temp.wrong(p text) returns bigint language sql as $$
  select count(*) from jsonb_to_recordset(pg_temp.view(p) -> 'people') x(id uuid, due bigint, advance bigint, oldest_due date)
  full join (select * from public.tenancy_balances where property_id = pg_temp.tn(p)) t on t.tenancy_id = x.id
  where (x.due, x.advance, x.oldest_due) is distinct from (t.due, t.advance, t.oldest_due);
$$;

-- ---------- a small PG, worked out by hand ----------
select pg_temp.as_user('a1');
select pg_temp.put('org', public.create_organization('Long PG')::text);
select pg_temp.put('p1', public.create_property(pg_temp.tn('org'), 'Bandra', 'Mumbai', null)::text);
select pg_temp.put('p2', public.create_property(pg_temp.tn('org'), 'Powai', 'Mumbai', null)::text);
select public.add_rooms_bulk(pg_temp.tn('p1'), 'Floor 1', '[{"name":"101","beds":6}]'::jsonb);
select pg_temp.stay('late', 'A'), pg_temp.stay('ahead', 'B'), pg_temp.stay('gone', 'C'), pg_temp.stay('settled', 'D'), pg_temp.stay('waived', 'E');
select pg_temp.put('booked', public.add_tenant((select b.id from public.beds b where b.label = 'F' and b.property_id = pg_temp.tn('p1')),
  'Booked Only', '+919811100009', null, pg_temp.d(5), 900000)::text);
-- Two late bills, the first part-paid and with its late fee; one more not due yet.
select pg_temp.put('b1', pg_temp.rent('late', '2026-01-01', pg_temp.d(-40), 900000)::text), pg_temp.put('b2', pg_temp.rent('late', '2026-02-01', pg_temp.d(-10), 950000)::text),
       pg_temp.rent('late', '2026-03-01', pg_temp.d(20), 950000);
select public.add_late_fee(pg_temp.tn('b1'), 20000, pg_temp.d(-30));
-- A late fee that was waived; someone who left without paying; a booking that was cancelled.
select pg_temp.put('b3', pg_temp.rent('waived', '2026-01-01', pg_temp.d(-15), 400000)::text);
select public.cancel_line(public.add_late_fee(pg_temp.tn('b3'), 20000, pg_temp.d(-9)), 'Waived');
select public.add_charge(pg_temp.tn('ahead'), 'Laundry', 100000, pg_temp.d(-1)), public.add_charge(pg_temp.tn('gone'), 'Key', 70000, pg_temp.d(-30)),
       public.add_charge(pg_temp.tn('settled'), 'Repair', 200000, pg_temp.d(-3)), pg_temp.rent('booked', '2026-04-01', pg_temp.d(-2), 330000);
select public.cancel_application(pg_temp.tn('booked')) where exists (select 1 from public.tenancies where id = pg_temp.tn('booked') and join_date > public.today_ist());
-- Paid last month, and today.
select public.record_payment(pg_temp.tn('late'), 500000, 'cash', null, date_trunc('month', public.today_ist())::date - 1);
select public.record_payment(pg_temp.tn('ahead'), 300000, 'cash', null, public.today_ist());
select pg_temp.as_admin();
update public.property_settings set billing_mode = 'calendar', due_day = 5, late_fee_kind = 'flat', late_fee_amount = 20000, late_fee_grace_days = 3 where property_id = pg_temp.tn('p1');
update public.bed_assignments set to_date = pg_temp.d(-1) where tenancy_id = pg_temp.tn('gone');
insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, status, recorded_by, recorded_role, decided_by, decided_at)
  values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn('settled'), 200000, 'deposit', public.today_ist(), 'confirmed',
          '00000000-0000-0000-0000-0000000000a1', 'owner', '00000000-0000-0000-0000-0000000000a1', now());
insert into public.memberships (org_id, user_id, role) values (pg_temp.tn('org'), '00000000-0000-0000-0000-0000000000a2', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, pg_temp.tn('p1') from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000a2';
-- From the warden: two cash entries, a UPI payment, and one entry sent back.
select pg_temp.as_user('a2');
select public.record_payment(pg_temp.tn('late'), 110000, 'cash', null, public.today_ist()), public.record_payment(pg_temp.tn('waived'), 220000, 'cash', null, public.today_ist()),
       public.record_payment(pg_temp.tn('gone'), 70000, 'upi', '123456789012', public.today_ist());
select pg_temp.put('back', public.record_payment(pg_temp.tn('waived'), 440000, 'cash', null, public.today_ist())::text);
select pg_temp.as_user('a1');
select public.decide_payment(pg_temp.tn('back'), false, 'Not received');

select is(pg_temp.view('p1') - '{people,late_bills,rules,cash}'::text[], jsonb_build_object(
  'collected', 300000,                                  -- not last month's, not the deposit's, not what waits
  'due', 2320000 + 70000 + 400000, 'late', 420000 + 950000 + 70000 + 400000, 'late_people', 3, 'waiting', 3), 'the figures');
select is(pg_temp.view('p1') -> 'cash', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000000a2', 'name', 'Suresh Kumar', 'count', 2, 'amount', 330000)),
  'cash the warden wrote down');
select is(pg_temp.view('p1') -> 'rules', '{"billing_mode": "calendar", "due_day": 5, "late_fee_kind": "flat", "late_fee_amount": 20000, "late_fee_grace_days": 3, "late_fee_cap": null}'::jsonb, 'the PG''s rules');
select is(pg_temp.view('p1') -> 'late_bills', jsonb_build_array(
  jsonb_build_object('id', pg_temp.tn('b1'), 'tenancy_id', pg_temp.tn('late'), 'due_date', pg_temp.d(-40), 'outstanding', 420000, 'fees', 20000),
  jsonb_build_object('id', pg_temp.tn('b3'), 'tenancy_id', pg_temp.tn('waived'), 'due_date', pg_temp.d(-15), 'outstanding', 400000, 'fees', 20000),
  jsonb_build_object('id', pg_temp.tn('b2'), 'tenancy_id', pg_temp.tn('late'), 'due_date', pg_temp.d(-10), 'outstanding', 950000, 'fees', 0)),
  'unpaid late rent, oldest first, with the late fees charged: a waived one too');
select is(pg_temp.person('p1', 'late') - '{terms,beds}'::text[], jsonb_build_object('id', pg_temp.tn('late'), 'status', 'active', 'name', 'Resident late', 'join_date', '2026-01-01', 'bill_from', null,
  'move_out_date', null, 'due', 2320000, 'advance', 0, 'oldest_due', pg_temp.d(-40), 'billed_from', '["2026-01-01", "2026-02-01", "2026-03-01"]'::jsonb), 'one resident, with the months already billed');
select is((select array[jsonb_array_length(x -> 'terms'), (x -> 'terms' -> 0 ->> 'rent')::int, jsonb_array_length(x -> 'beds')] from pg_temp.person('p1', 'late') x), array[1, 900000, 1], 'with rent and bed');
select is(pg_temp.person('p1', 'ahead') ->> 'advance', '200000', 'paid ahead');
select is(pg_temp.person('p1', 'gone') ->> 'due', '70000', 'who left still owes');
select is(pg_temp.person('p1', 'booked'), null, 'a cancelled booking is left out');
select is(pg_temp.wrong('p1'), 0::bigint, 'each balance is the balance view''s');
select is((select array[count(*), sum((b ->> 'total')::bigint), sum((b ->> 'paid')::bigint), sum((b ->> 'outstanding')::bigint)] from jsonb_array_elements(public.rent_bills(pg_temp.tn('p1'))) b),
  array[8, 2820000 + 100000 + 70000 + 200000 + 400000, 500000 + 100000 + 200000, 2790000]::numeric[], 'every bill, for the download');

-- ---------- a PG with more than 1,000 of everything ----------
select pg_temp.as_admin();
-- 1,060 residents with one bill each. The first 1,048 paid it late, with the late fee; the newest 12 haven't paid, and 10 of them were charged their fee yesterday.
create temp table r on commit drop as
  select n, public.uuid_v7() as tenant, public.uuid_v7() as stay, public.uuid_v7() as bill, n <= 1048 as paid, n > 1050 or n <= 1048 as fee, pg_temp.d(-10 - (1060 - n) / 4) as due from generate_series(1, 1060) n;
insert into public.tenants (id, org_id, full_name, phone, created_by)
  select tenant, pg_temp.tn('org'), 'Many ' || n, '+9171' || lpad(n::text, 8, '0'), '00000000-0000-0000-0000-0000000000a1' from r;
insert into public.tenancies (id, org_id, property_id, tenant_id, join_date, created_by) select stay, pg_temp.tn('org'), pg_temp.tn('p2'), tenant, due - 5, '00000000-0000-0000-0000-0000000000a1' from r;
insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by) select pg_temp.tn('org'), stay, due - 5, 800000, '[]', '00000000-0000-0000-0000-0000000000a1' from r;
insert into public.invoices (id, org_id, property_id, tenancy_id, kind, period_from, period_to, due_date, created_by)
  select bill, pg_temp.tn('org'), pg_temp.tn('p2'), stay, 'rent', due - 5, due + 24, due, '00000000-0000-0000-0000-0000000000a1' from r;
insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, created_by)
  select pg_temp.tn('org'), bill, stay, 'rent', 'Rent', due - 5, due + 24, 800000, '00000000-0000-0000-0000-0000000000a1' from r;
insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, created_by)
  select pg_temp.tn('org'), bill, stay, 'late_fee', 'Late fee', pg_temp.d(-1), pg_temp.d(-1), 20000, '00000000-0000-0000-0000-0000000000a1' from r where fee order by n;
insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, status, recorded_by, recorded_role, decided_by, decided_at)
  select pg_temp.tn('org'), pg_temp.tn('p2'), stay, 820000, 'cash', due + 4, 'confirmed', '00000000-0000-0000-0000-0000000000a1', 'owner', '00000000-0000-0000-0000-0000000000a1', now() from r where paid;
analyze public.invoices, public.invoice_lines, public.payments, public.tenancies, public.tenants, public.tenancy_terms;
grant select on r to authenticated;

select pg_temp.as_user('a1');
select is(pg_temp.view('p2') - '{people,late_bills,rules,cash,collected}'::text[], jsonb_build_object('due', 12 * 800000 + 10 * 20000, 'late', 12 * 800000 + 10 * 20000, 'late_people', 12, 'waiting', 0),
  'the figures of 1,060 residents');
select is((pg_temp.view('p2') -> 'collected')::bigint, (select coalesce(sum(amount), 0)::bigint from public.payments where property_id = pg_temp.tn('p2') and paid_on >= date_trunc('month', public.today_ist())),
  'and what they paid this month');
select is(jsonb_array_length(pg_temp.view('p2') -> 'people'), 1060, 'every resident is there');
select is(pg_temp.wrong('p2'), 0::bigint, 'with the right balance');
select is((select array_agg(n order by n) from r join jsonb_array_elements(pg_temp.view('p2') -> 'late_bills') b on b ->> 'id' = r.bill::text where b -> 'fees' = '0'), array[1049, 1050],
  'of over 1,000 late fees, none is missed: only two bills are without');
select is((select count(distinct (b ->> 'tenancy_id')) || ' of ' || count(*) from jsonb_array_elements(public.rent_bills(pg_temp.tn('p2'))) b), '1060 of 1060', 'the download has every bill once');
select is((select bool_and(ok) from (select b ->> 'due_date' >= lag(b ->> 'due_date') over (order by o) as ok from jsonb_array_elements(public.rent_bills(pg_temp.tn('p2'))) with ordinality x(b, o)) y), true, 'oldest first');

-- ---------- only for the PG's owner ----------
select pg_temp.as_user('a2');
select ok((select sum(amount) from public.payments where property_id = pg_temp.tn('p1')) > 0, 'a warden can read their own entries,');
select is(pg_temp.view('p1'), null, 'but gets no totals');
select is(public.rent_bills(pg_temp.tn('p1')), null, 'and no bills');
select pg_temp.as_user('a3');
select public.create_organization('Another PG');
select is(pg_temp.view('p1'), null, 'another owner gets nothing');
select is(public.rent_bills(pg_temp.tn('p1')), null, 'and no bills');
select is(public.rent_view('00000000-0000-0000-0000-0000000000ff'), null, 'a PG that doesn''t exist');
select pg_temp.as_admin();
set local role anon;
select throws_ok(format('select public.rent_view(%L)', pg_temp.tn('p1')), '42501', null, 'signed out: the figures are closed');
select throws_ok(format('select public.rent_bills(%L)', pg_temp.tn('p1')), '42501', null, 'and the bills');
set local role postgres;

-- ---------- the morning check reads the same ----------
select is(public.wa_figure_differences(pg_temp.tn('p1'), '00000000-0000-0000-0000-0000000000a1'), '[]', 'WhatsApp gives the same for the small PG');
select is(public.wa_figure_differences(pg_temp.tn('p2'), '00000000-0000-0000-0000-0000000000a1'), '[]', 'and for the large one');
do $$ begin
  execute replace(pg_get_functiondef('public.rent_view(uuid)'::regprocedure), 'where p.oldest_due < v_today)', 'where p.oldest_due < v_today - 20)');
end $$;
select is(public.wa_figure_differences(pg_temp.tn('p1'), '00000000-0000-0000-0000-0000000000a1'), '[{"figure": "late", "web": 2, "whatsapp": 3}]'::jsonb, 'a fault in what the pages read is found');
select is((select public.wa_web_figures(pg_temp.tn('p1'), '00000000-0000-0000-0000-0000000000a3') -> 'owed'), 'null'::jsonb, 'someone who isn''t the owner has no figures to compare');

select * from finish();
rollback;
