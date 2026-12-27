-- Rent paid at the desk: proof, approval, cash, flags, changing a bill, a PG with no warden.
-- Spec: docs/specs/2026-12-27-rent-proof/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner.a@r.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'owner.b@r.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e3', 'warden@r.test',  now(), 'authenticated', 'authenticated');
update public.profiles set full_name = 'Suresh Patil' where id = '00000000-0000-0000-0000-0000000000e3';

create function pg_temp.act(p_who text) returns void language sql as $$
  select set_config('role', case when p_who = 'anon' then 'anon' else 'authenticated' end, true),
         set_config('request.jwt.claims', case when p_who = 'anon' then '{"role":"anon"}' else json_build_object('sub',
           '00000000-0000-0000-0000-0000000000' || case p_who when 'owner' then 'e1' when 'other' then 'e2' else 'e3' end,
           'role', 'authenticated')::text end, true);
$$;
create function pg_temp.v(p text) returns uuid language sql as $$ select nullif(current_setting('t.' || p, true), '')::uuid $$;
create function pg_temp.bed(p_room text, p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = p_room and b.label = p_label and b.org_id = pg_temp.v('org');
$$;
-- One rent bill for this month: ₹9,500, due p_due days from today.
create function pg_temp.bill(p_stay text, p_due integer, p_rent bigint default 950000) returns uuid language sql as $$
  select public.create_rent_invoice(pg_temp.v(p_stay), date_trunc('month', public.today_ist())::date,
    (date_trunc('month', public.today_ist()) + interval '1 month - 1 day')::date, public.today_ist() + p_due,
    jsonb_build_array(jsonb_build_object('kind', 'rent', 'description', 'Rent', 'from', date_trunc('month', public.today_ist())::date,
      'to', (date_trunc('month', public.today_ist()) + interval '1 month - 1 day')::date, 'amount', p_rent)));
$$;
create function pg_temp.st(p_bill text) returns text language sql security definer as $$
  select (public.bill_now(pg_temp.v(p_bill))).state;
$$;
-- "paid waiting due" in rupees.
create function pg_temp.sums(p_bill text) returns text language sql security definer as $$
  select b.paid / 100 || ' ' || b.waiting / 100 || ' ' || b.due / 100 from public.bill_now(pg_temp.v(p_bill)) b;
$$;
create function pg_temp.req(p_bill text) returns uuid language sql security definer as $$
  select (public.bill_now(pg_temp.v(p_bill))).request_id;
$$;
create function pg_temp.ver(p_bill text) returns integer language sql security definer as $$
  select (public.bill_now(pg_temp.v(p_bill))).version;
$$;
create function pg_temp.left_(p_bill text) returns bigint language sql security definer as $$
  select (public.bill_now(pg_temp.v(p_bill))).left_to_pay;
$$;
-- A screenshot from the tenant, as the app sends it: a place, the file, then "sent".
create function pg_temp.proof(p_link text, p_bill text) returns text language plpgsql as $$
declare s jsonb;
begin
  perform pg_temp.act('anon');
  s := public.tenant_proof_slot(current_setting('t.' || p_link), pg_temp.v(p_bill));
  insert into storage.objects (bucket_id, name) values ('proofs', s ->> 'path');
  return public.tenant_send_proof(current_setting('t.' || p_link), array[(s ->> 'proof_id')::uuid]);
end;
$$;
create function pg_temp.approve(p_bill text, p_cash_only boolean default false) returns jsonb language plpgsql as $$
begin
  perform pg_temp.act('owner');
  return public.approve_rent(pg_temp.req(p_bill), pg_temp.ver(p_bill), pg_temp.left_(p_bill), p_cash_only);
end;
$$;

-- ---------- a PG with a warden, one without ----------
select pg_temp.act('other');
select public.create_organization('Lotus Hostel');
select pg_temp.act('owner');
select set_config('t.org', public.create_organization('Skyline PG')::text, true);
select set_config('t.p1', public.create_property(pg_temp.v('org'), 'Skyline', 'Bengaluru', null)::text, true);
select set_config('t.p2', public.create_property(pg_temp.v('org'), 'Hilltop', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(pg_temp.v('p1'), 'Floor 1', '[{"name":"101","beds":3},{"name":"102","beds":3},{"name":"103","beds":3}]'::jsonb);
select public.add_rooms_bulk(pg_temp.v('p2'), 'Floor 1', '[{"name":"201","beds":3}]'::jsonb);
select set_config('t.' || x.k, public.add_tenant(pg_temp.bed(x.room, x.bed), x.name, x.phone, null, '2026-11-01', 950000)::text, true)
from (values ('karan', '101', 'A', 'Karan Deshpande', '+919800000301'), ('asha', '101', 'B', 'Asha Rao', '+919800000302'),
             ('bina', '101', 'C', 'Bina Shah', '+919800000303'), ('chitra', '102', 'A', 'Chitra Nair', '+919800000304'),
             ('dev', '102', 'B', 'Dev Jain', '+919800000305'), ('esha', '102', 'C', 'Esha Roy', '+919800000306'),
             ('farid', '103', 'A', 'Farid Khan', '+919800000307'), ('hema', '201', 'A', 'Hema Pai', '+919800000308'),
             ('ira', '201', 'B', 'Ira Sen', '+919800000309')) as x(k, room, bed, name, phone);
set local role postgres;
insert into public.memberships (org_id, user_id, role) values (pg_temp.v('org'), '00000000-0000-0000-0000-0000000000e3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, pg_temp.v('p1') from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000e3';
select pg_temp.act('owner');
select set_config('t.l_' || k, public.tenant_link_token(pg_temp.v(k)), true) from unnest(array['karan','asha','bina','chitra','dev','esha','farid','hema','ira']) k;
select set_config('t.b_' || k, pg_temp.bill(k, 2)::text, true) from unnest(array['karan','asha','bina','chitra','dev','esha','farid','hema','ira']) k;

-- ---------- no UPI ----------
update public.property_settings set upi_id = 'skyline@okhdfc', payee_name = 'Skyline' where property_id = pg_temp.v('p1');
select is((select upi_id || payee_name from public.property_settings where property_id = pg_temp.v('p1')), null, 'a UPI ID can''t be saved');

-- ---------- online ----------
select is(pg_temp.st('b_karan'), 'not_paid', 'a new bill is not paid');
select pg_temp.act('anon');
select throws_ok(format('select public.tenant_proof_slot(%L, %L)', current_setting('t.l_asha'), pg_temp.v('b_karan')), 'P0002', 'Bill not found',
  'a tenant can''t touch another''s bill');
select set_config('t.slot', public.tenant_proof_slot(current_setting('t.l_karan'), pg_temp.v('b_karan')) ->> 'proof_id', true);
select throws_ok(format('select public.tenant_send_proof(%L, array[%L]::uuid[])', current_setting('t.l_karan'), current_setting('t.slot')), '22023',
  'The screenshot did not arrive. Please try again.', 'nothing is sent without the file');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('proofs', 'org/x/proofs/y') $$, '42501', null, 'a file only on a path just issued');
select is(pg_temp.proof('l_karan', 'b_karan'), 'waiting', 'a screenshot: waiting for approval');
select is(pg_temp.sums('b_karan'), '0 9500 0', 'all of it waits, nothing is due');
select throws_ok(format('select public.tenant_proof_slot(%L, %L)', current_setting('t.l_karan'), pg_temp.v('b_karan')), '22023', null, 'not sent twice');
select throws_ok(format('select public.tenant_paid_cash(%L, %L)', current_setting('t.l_karan'), pg_temp.v('b_karan')), '22023', null, 'nor as cash as well');
select throws_ok(format('select public.approve_rent(%L, 1, 1)', pg_temp.req('b_karan')), '42501', null, 'a tenant can''t approve');
select pg_temp.act('warden');
select throws_ok(format('select public.approve_rent(%L, %s, 950000)', pg_temp.req('b_karan'), pg_temp.ver('b_karan')), '42501', null, 'nor can a warden');
select is((select count(*)::int from public.rent_requests), 0, 'a warden reads no request');
select is((select count(*)::int from public.rent_proofs) + (select count(*)::int from storage.objects where bucket_id = 'proofs'), 0, 'and no screenshot');
select throws_ok(format('select public.log_proof_view(%L)', pg_temp.req('b_karan')), '42501', null, 'even by asking');
select is(public.rent_desk(pg_temp.v('p1')), null, 'or the collection');
select is(public.owner_bill(pg_temp.v('b_karan')), null, 'or a bill''s history');
select pg_temp.act('other');
select is(public.owner_bill(pg_temp.v('b_karan')), null, 'nor another PG''s owner');
select throws_ok(format('select public.approve_rent(%L, %s, 950000)', pg_temp.req('b_karan'), pg_temp.ver('b_karan')), '42501', null, 'who can''t approve either');
select pg_temp.act('owner');
select is((select count(*)::int from storage.objects where bucket_id = 'proofs'), 0, 'the owner sees no file before the log entry');
select is(cardinality(public.log_proof_view(pg_temp.req('b_karan'))), 1, 'opening it is written down');
select is((select count(*)::int from storage.objects where bucket_id = 'proofs'), 1, 'then the file can be opened');
select throws_ok(format('select public.approve_rent(%L, %s, 950000)', pg_temp.req('b_karan'), pg_temp.ver('b_karan') - 1), '22023', null, 'not what the owner was looking at: look again');
select throws_ok(format('select public.approve_rent(%L, %s, 940000)', pg_temp.req('b_karan'), pg_temp.ver('b_karan')), '22023', null, 'also when the bill changed');
select set_config('t.r_karan', pg_temp.req('b_karan')::text, true), set_config('t.n', pg_temp.ver('b_karan')::text, true);
select is(pg_temp.approve('b_karan') ->> 'status', 'approved', 'the owner approves');
select is(public.approve_rent(pg_temp.v('r_karan'), current_setting('t.n')::int, 950000) ->> 'status', 'approved', 'a second tap says the same');
select results_eq(format($$ select amount, method::text, sent_at is not null, decided_at is not null from public.payments where tenancy_id = %L $$, pg_temp.v('karan')),
  $$ values (950000::bigint, 'upi', true, true) $$, 'and records it once, with both times');
select is(pg_temp.st('b_karan') || ' ' || pg_temp.sums('b_karan'), 'paid 9500 0 0', 'paid');
select throws_ok($$ update public.payments set sent_at = now() $$, '42501', null, 'the times can''t be changed');
select throws_ok($$ delete from public.bill_events $$, '42501', null, 'nor the history');

-- ---------- full cash, by both ----------
select pg_temp.act('warden');
select throws_ok(format('select public.warden_record_cash(%L, 960000)', pg_temp.v('b_asha')), '22023', 'Only ₹9500 is left on this bill', 'not more than the bill');
select is(public.warden_record_cash(pg_temp.v('b_asha'), 950000), 'waiting', 'the warden records full cash');
select is(public.warden_record_cash(pg_temp.v('b_asha'), 950000), 'waiting', 'tapped twice');
select pg_temp.act('anon');
select is(public.tenant_paid_cash(current_setting('t.l_asha'), pg_temp.v('b_asha')), 'waiting', 'the tenant says the same');
select is(pg_temp.sums('b_asha'), '0 9500 0', 'counted once');
select pg_temp.act('owner');
select is(pg_temp.approve('b_asha') ->> 'status', 'approved', 'approved');
select is((select count(*) || ' ' || max(amount) from public.payments where tenancy_id = pg_temp.v('asha')), '1 950000', 'and recorded once');
-- The tenant first.
select pg_temp.act('anon');
select is(public.tenant_paid_cash(current_setting('t.l_bina'), pg_temp.v('b_bina')), 'waiting', 'the tenant first');
select pg_temp.act('warden');
select is((select b ->> 'claimed' from jsonb_array_elements(public.warden_desk(pg_temp.v('p1')) -> 'bills') b where b ->> 'name' = 'Bina Shah'), 'true', 'the warden is asked');
select is(public.warden_record_cash(pg_temp.v('b_bina'), 950000), 'waiting', 'and confirms');
select is(pg_temp.sums('b_bina'), '0 9500 0', 'still once');
select pg_temp.act('owner');
select is((public.owner_bill(pg_temp.v('b_bina')) #>> '{request,cash_confirmed}') || (public.owner_bill(pg_temp.v('b_bina')) #>> '{request,cash_by}'), 'trueSuresh', 'both say so');

-- ---------- part cash and a screenshot: one request ----------
select pg_temp.act('warden');
select is(public.warden_record_cash(pg_temp.v('b_chitra'), 400000), 'part_cash', '₹4,000 of ₹9,500');
select is(pg_temp.sums('b_chitra'), '0 4000 5500', '₹5,500 is still due');
select is((select due from public.staff_rent_owed(pg_temp.v('p1')) where name = 'Chitra Nair'), 550000::bigint, 'the warden sees the rest');
select pg_temp.act('anon');
select throws_ok(format('select public.tenant_paid_cash(%L, %L)', current_setting('t.l_chitra'), pg_temp.v('b_chitra')), '22023', null, 'the rest isn''t cash by a tap');
select is(pg_temp.proof('l_chitra', 'b_chitra'), 'waiting', 'then the screenshot');
select is(pg_temp.sums('b_chitra'), '0 9500 0', 'all of it waits');
select pg_temp.act('owner');
select is((select count(*) || max(r ->> 'cash') || max(r ->> 'rest') from jsonb_array_elements(public.rent_desk(pg_temp.v('p1')) -> 'requests') r where r ->> 'tenancy_id' = current_setting('t.chitra')),
  '1400000550000', 'one request: ₹4,000 cash, the screenshot should show ₹5,500');
select set_config('t.pay', pg_temp.approve('b_chitra') ->> 'payment_id', true);
select results_eq(format($$ select method::text, amount from public.payments where tenancy_id = %L order by amount $$, pg_temp.v('chitra')),
  $$ values ('cash', 400000::bigint), ('upi', 550000) $$, 'both parts are recorded');
select is((select count(*)::int from public.receipts r join public.payments p on p.id = r.payment_id where p.tenancy_id = pg_temp.v('chitra')), 1, 'with one receipt');
select is((public.receipt_view(pg_temp.v('pay')) ->> 'amount')::bigint, 950000::bigint, 'for all of it');
select lives_ok(format($$ select public.decide_payment(%L, false, 'Wrong bill') $$, pg_temp.v('pay')), 'undone');
select is(pg_temp.sums('b_chitra'), '0 0 9500', 'both parts together');

-- ---------- the cash alone; correcting; disputing ----------
select pg_temp.act('warden');
select is(public.warden_record_cash(pg_temp.v('b_dev'), 500000), 'part_cash', '₹5,000');
select throws_ok(format('select public.warden_record_cash(%L, 300000, 200000)', pg_temp.v('b_dev')), '22023', null, 'a correction names what they saw');
select is(public.warden_record_cash(pg_temp.v('b_dev'), 400000, 500000), 'part_cash', 'corrected to ₹4,000');
select pg_temp.act('owner');
select is((pg_temp.approve('b_dev', true) ->> 'status') || ' ' || pg_temp.sums('b_dev') || ' ' || pg_temp.st('b_dev'), 'approved 4000 0 5500 part_paid', 'approving the cash alone leaves the rest due');
select is(pg_temp.proof('l_dev', 'b_dev') || pg_temp.sums('b_dev'), 'waiting4000 5500 0', 'then the rest');
select pg_temp.act('owner');
select is((pg_temp.approve('b_dev') ->> 'status') || pg_temp.st('b_dev'), 'approvedpaid', 'paid');
select pg_temp.act('warden');
select is(public.warden_record_cash(pg_temp.v('b_esha'), 950000), 'waiting', 'cash that the tenant says is wrong');
select is(public.warden_record_cash(pg_temp.v('b_esha'), 0, 950000), 'not_paid', 'an entry for the wrong person can be removed');
select is(public.warden_record_cash(pg_temp.v('b_esha'), 400000), 'part_cash', 'recorded again');
select pg_temp.act('anon');
select is(public.tenant_cash_wrong(current_setting('t.l_esha'), pg_temp.v('b_esha')), 'flagged', 'wrong');
select pg_temp.act('owner');
select throws_ok(format('select public.approve_rent(%L, %s, 950000, true)', pg_temp.req('b_esha'), pg_temp.ver('b_esha')), '22023', null, 'disputed cash can''t be approved');
select lives_ok(format($$ select public.flag_rent(%L, %s, 'cash_wrong', 'Please check with Esha') $$, pg_temp.req('b_esha'), pg_temp.ver('b_esha')), 'the owner flags it');
select throws_ok(format('select public.approve_rent(%L, %s, 950000, true)', pg_temp.req('b_esha'), pg_temp.ver('b_esha')), '22023', null, 'still not, before the warden replies');
select is((select count(*)::int from public.bill_status where state = 'flagged' and owner_turn), 0, 'it is with the warden');
select pg_temp.act('anon');
select unalike(public.tenant_view(current_setting('t.l_esha'))::text, '%Please check with Esha%', 'the tenant never sees the note');
select alike(public.tenant_view(current_setting('t.l_esha'))::text, '%cash_wrong%', 'only the reason');
select pg_temp.act('warden');
select is((select b #>> '{flag,note}' from jsonb_array_elements(public.warden_desk(pg_temp.v('p1')) -> 'bills') b where b ->> 'name' = 'Esha Roy'), 'Please check with Esha', 'the warden does');
select throws_ok(format($$ select public.warden_reply(%L, ' ', true) $$, pg_temp.req('b_esha')), '22023', 'Write what happened', 'a reply needs words');
select is(public.warden_reply(pg_temp.req('b_esha'), 'She paid ₹4,500, I wrote 4,000', true, 450000), 'flagged', 'the reply, with the right amount');
select pg_temp.act('owner');
select is((select owner_turn from public.bill_status where invoice_id = pg_temp.v('b_esha')), true, 'back with the owner');
select pg_temp.act('owner');
select is((pg_temp.approve('b_esha', true) ->> 'status') || pg_temp.sums('b_esha'), 'approved4500 0 5000', 'who can approve it now');

-- ---------- a short screenshot: flag, more cash or another screenshot ----------
select is(pg_temp.proof('l_farid', 'b_farid'), 'waiting', 'a short screenshot');
select pg_temp.act('owner');
select throws_ok(format('select public.flag_rent(%L, %s, null)', pg_temp.req('b_farid'), pg_temp.ver('b_farid')), '22023', 'Pick a reason', 'a flag needs a reason');
select lives_ok(format($$ select public.flag_rent(%L, %s, 'short', '₹500 short') $$, pg_temp.req('b_farid'), pg_temp.ver('b_farid')), 'flagged');
select pg_temp.act('anon');
select throws_ok(format('select public.tenant_proof_slot(%L, %L)', current_setting('t.l_farid'), pg_temp.v('b_farid')), '22023', 'The owner is checking this payment', 'the tenant waits');
select pg_temp.act('owner');
select is(public.unflag_rent(pg_temp.req('b_farid'), pg_temp.ver('b_farid')), 'waiting', 'the flag can be removed any time');
select lives_ok(format($$ select public.flag_rent(%L, %s, 'short') $$, pg_temp.req('b_farid'), pg_temp.ver('b_farid')), 'and put back');
select is(public.ask_rent_again(pg_temp.req('b_farid'), pg_temp.ver('b_farid'), 'It shows ₹9,000. Pay ₹500 more.'), 'screenshot_needed', 'or another screenshot is asked for');
select is(pg_temp.sums('b_farid'), '0 0 9500', 'nothing waits meanwhile');
select is(pg_temp.proof('l_farid', 'b_farid'), 'waiting', 'they send one more');
select pg_temp.act('owner');
select is((select screenshots from public.rent_requests where id = pg_temp.req('b_farid')), 2, 'both are kept');
select lives_ok(format($$ select public.flag_rent(%L, %s, 'short') $$, pg_temp.req('b_farid'), pg_temp.ver('b_farid')), 'flagged again');
select pg_temp.act('warden');
select is(public.warden_reply(pg_temp.req('b_farid'), 'Took ₹500 in cash', true, 50000), 'flagged', 'the missing ₹500 in cash');
select pg_temp.act('owner');
select pg_temp.act('owner');
select is(pg_temp.approve('b_farid') ->> 'status', 'approved', 'approved without the flag being removed first');
select is((select string_agg(method || ' ' || amount, ', ' order by amount) from public.payments where tenancy_id = pg_temp.v('farid')), 'cash 50000, upi 900000', 'both parts');
select ok((select count(*) from jsonb_array_elements(public.owner_bill(pg_temp.v('b_farid')) -> 'events') e where e ->> 'kind' in ('flagged', 'unflagged', 'replied', 'asked_again')) = 6, 'every flag and reply is kept');

-- ---------- a claim that isn't true ----------
select public.add_charge(pg_temp.v('farid'), 'Electricity', 60000, public.today_ist());
select set_config('t.b_el', (select id::text from public.invoices where tenancy_id = pg_temp.v('farid') and kind = 'one_off'), true);
select pg_temp.act('anon');
select is(public.tenant_paid_cash(current_setting('t.l_farid'), pg_temp.v('b_el')), 'waiting', 'each bill on its own');
select pg_temp.act('owner');
select is(public.ask_rent_again(pg_temp.req('b_el'), pg_temp.ver('b_el'), 'We didn''t get this cash'), 'not_paid', 'no such cash: not paid again');
select pg_temp.act('anon');
select alike(public.tenant_view(current_setting('t.l_farid'))::text, '%We didn''t get this cash%', 'and the tenant is told why');

-- ---------- the month adds up ----------
select pg_temp.act('owner');
select ok((select billed = collected + waiting + due and billed = 7 * 950000 + 60000 and online + cash = collected from public.rent_month(pg_temp.v('p1'), public.today_ist())),
  'collected + waiting + not paid = billed');
select is((public.rent_view(pg_temp.v('p1')) ->> 'collected')::bigint, (select collected from public.rent_month(pg_temp.v('p1'), public.today_ist())), 'the same everywhere');

-- ---------- late fee, and changing the bill ----------
set local role postgres;
update public.invoices set due_date = public.today_ist() - 5 where id = pg_temp.v('b_chitra');
select pg_temp.act('owner');
select isnt(public.add_late_fee(pg_temp.v('b_chitra'), 30000, public.today_ist()), null, 'late: a fee');
select throws_ok(format('select public.change_bill(%L, %L, 950000, true)', pg_temp.v('chitra'), pg_temp.v('b_chitra')), '22023', null, 'the total they saw has changed');
select lives_ok(format('select public.change_bill(%L, %L, 980000, true)', pg_temp.v('chitra'), pg_temp.v('b_chitra')), 'the fee is removed');
select is(pg_temp.sums('b_chitra'), '0 0 9500', 'at once');
select throws_ok(format('select public.change_bill(%L, %L, 950000, true)', pg_temp.v('chitra'), pg_temp.v('b_chitra')), '22023', 'Nothing to change', 'a second tap does nothing');
select is((select count(*)::int from public.bill_events where invoice_id = pg_temp.v('b_chitra') and kind = 'bill_changed'), 1, 'one change, so one message');
select is(public.add_late_fee(pg_temp.v('b_chitra'), 30000, public.today_ist()), null, 'and it doesn''t come back');
select is(pg_temp.proof('l_chitra', 'b_chitra'), 'waiting', 'a payment waits');
select pg_temp.act('owner');
select lives_ok(format($$ select public.change_bill(%L, %L, 950000, false, 900000, %L, jsonb_build_array(jsonb_build_object('invoice_id', %L::uuid, 'lines',
    jsonb_build_array(jsonb_build_object('description', 'Rent', 'from', date_trunc('month', public.today_ist())::date, 'to', public.today_ist(), 'amount', 900000))))) $$,
  pg_temp.v('chitra'), pg_temp.v('b_chitra'), date_trunc('month', public.today_ist())::date, pg_temp.v('b_chitra')), 'a new rent, this month onwards');
select is(pg_temp.st('b_chitra') || ' ' || pg_temp.sums('b_chitra'), 'waiting 0 9000 0', 'the payment stays, against the new total');
select is((select monthly_rent from public.tenancy_terms where tenancy_id = pg_temp.v('chitra') order by effective_from desc limit 1), 900000::bigint, 'and next month''s');
select throws_ok(format($$ select public.change_bill(%L, %L, 950000, false, 800000, null, jsonb_build_array(jsonb_build_object('invoice_id', %L::uuid, 'lines', '[]'::jsonb))) $$,
  pg_temp.v('karan'), pg_temp.v('b_karan'), pg_temp.v('b_karan')), '22023', 'This month is already paid. The new rent starts next month.', 'a paid month stays');
select throws_ok(format($$ select public.change_bill(%L, %L, 950000, false, 300000, null, jsonb_build_array(jsonb_build_object('invoice_id', %L::uuid, 'lines',
    jsonb_build_array(jsonb_build_object('description', 'Rent', 'from', date_trunc('month', public.today_ist())::date, 'to', public.today_ist(), 'amount', 300000))))) $$,
  pg_temp.v('esha'), pg_temp.v('b_esha'), pg_temp.v('b_esha')), '22023', 'The bill can''t go below what is already approved', 'not below what is approved');
select pg_temp.act('warden');
select throws_ok(format('select public.change_bill(%L, %L, 900000, false, 100000)', pg_temp.v('chitra'), pg_temp.v('b_chitra')), '42501', null, 'a warden can''t change rent');

-- Sent on time: no fee, however late it is approved.
set local role postgres;
update public.rent_requests set sent_at = now() - interval '6 days' where id = pg_temp.req('b_chitra');
delete from public.invoice_lines where invoice_id = pg_temp.v('b_chitra') and description = 'Late fee removed';
delete from public.invoice_lines where invoice_id = pg_temp.v('b_chitra') and kind = 'late_fee';
select pg_temp.act('owner');
select is(public.add_late_fee(pg_temp.v('b_chitra'), 30000, public.today_ist()), null, 'sent before the due date: no late fee');

-- ---------- a PG with no warden ----------
select is(public.owner_received_cash(pg_temp.v('b_hema'), 400000, 950000) is not null, true, 'the owner took ₹4,000');
select is(pg_temp.st('b_hema') || ' ' || pg_temp.sums('b_hema'), 'part_paid 4000 0 5500', 'approved at once, the rest is due');
select throws_ok(format('select public.owner_received_cash(%L, 400000, 950000)', pg_temp.v('b_hema')), '22023', null, 'a second tap isn''t a second payment');
select is(pg_temp.proof('l_hema', 'b_hema'), 'waiting', 'the rest by screenshot');
select pg_temp.act('owner');
select lives_ok(format($$ select public.flag_rent(%L, %s, 'not_found') $$, pg_temp.req('b_hema'), pg_temp.ver('b_hema')), 'a flag');
select is((select owner_turn from public.bill_status where invoice_id = pg_temp.v('b_hema')), true, 'stays with the owner');
select pg_temp.act('owner');
select is((pg_temp.approve('b_hema') ->> 'status') || pg_temp.st('b_hema'), 'approvedpaid', 'unflag and approve in one step');
select pg_temp.act('anon');
select is(public.tenant_paid_cash(current_setting('t.l_ira'), pg_temp.v('b_ira')), 'waiting', 'a tenant says cash');
select pg_temp.act('owner');
select pg_temp.act('owner');
select is(pg_temp.approve('b_ira') ->> 'status', 'approved', 'the owner has it');
select is((select method || ' ' || amount from public.payments where tenancy_id = pg_temp.v('ira')), 'cash 950000', 'approved as cash');

-- ---------- nobody else ----------
select pg_temp.act('anon');
select throws_ok($$ select * from public.rent_requests $$, '42501', null, 'signed out: no requests');
select throws_ok($$ select * from public.bill_events $$, '42501', null, 'no history');
select throws_ok(format('select public.warden_record_cash(%L, 100)', pg_temp.v('b_ira')), '42501', null, 'no cash entries');
select pg_temp.act('warden');
select throws_ok(format('select public.warden_record_cash(%L, 100)', pg_temp.v('b_ira')), 'P0002', null, 'a warden of another PG: nothing');

-- ---------- leaving, and deleting screenshots ----------
select pg_temp.act('owner');
set local role postgres;
update public.tenancies set join_date = public.today_ist() - 300, move_out_date = public.today_ist() - 200 where id = pg_temp.v('chitra');
select pg_temp.act('owner');
select throws_ok(format($$ select public.settle_move_out(%L, '[]', 'none') $$, pg_temp.v('chitra')), '22023', 'Check their waiting payments first', 'not settled while a payment waits');
select pg_temp.act('owner');
select is((pg_temp.approve('b_chitra') ->> 'status'), 'approved', 'dealt with');
select lives_ok(format($$ select public.settle_move_out(%L, '[]', 'none') $$, pg_temp.v('chitra')), 'then settled');
select is((select count(*)::int from public.begin_proof_deletion(pg_temp.v('p1'))), 2, 'with the ID photo''s date their screenshots go too');
select is((select count(*)::int from storage.objects where bucket_id = 'proofs' and name in (select storage_path from public.rent_proofs where tenancy_id = pg_temp.v('chitra'))), 2, 'the owner''s app may remove the files');
select is(public.finish_proof_deletion(array(select id from public.rent_proofs where tenancy_id = pg_temp.v('chitra'))), 0, 'not marked deleted while a file is there');

-- ---------- a resident's details, and the PDF ----------
set local role postgres;
update public.tenants set home_town = 'Nagpur', family_name = 'Sunita Shah' where id = (select tenant_id from public.tenancies where id = pg_temp.v('karan'));
insert into public.id_documents (id, org_id, tenancy_id, doc_type, storage_path, status, content_type, uploaded_at, deleted_at)
select x.id::uuid, pg_temp.v('org'), pg_temp.v('karan'), x.type::public.id_doc_type, 'org/' || pg_temp.v('org') || '/ids/' || x.id, x.status::public.id_doc_status, 'image/jpeg', now(),
  case when x.status = 'deleted' then now() end
from (values ('0a000000-0000-4000-8000-0000000000d1', 'aadhaar', 'accepted'), ('0a000000-0000-4000-8000-0000000000d2', 'pan', 'deleted')) x(id, type, status);
insert into storage.objects (bucket_id, name) values ('ids', 'org/' || pg_temp.v('org') || '/ids/0a000000-0000-4000-8000-0000000000d1');
select pg_temp.act('anon');
select throws_ok(format('select public.tenant_details(%L)', pg_temp.v('karan')), '42501', null, 'signed out: no details');
select throws_ok(format('select * from public.log_tenant_pdf(%L)', pg_temp.v('karan')), '42501', null, 'and no PDF');
select pg_temp.act('warden');
select is(public.tenant_details(pg_temp.v('karan')), null, 'a warden gets nothing');
select throws_ok(format('select * from public.log_tenant_pdf(%L)', pg_temp.v('karan')), '42501', null, 'and no PDF');
select pg_temp.act('other');
select is(public.tenant_details(pg_temp.v('karan')), null, 'nor another PG''s owner');
select throws_ok(format('select * from public.log_tenant_pdf(%L)', pg_temp.v('karan')), '42501', null, 'and no PDF');
select pg_temp.act('owner');
select is((select concat_ws('|', d ->> 'home_town', d ->> 'family_name', d ->> 'rent', d #>> '{pg,name}', jsonb_array_length(d -> 'documents'), d #>> '{documents,0,type}')
           from public.tenant_details(pg_temp.v('karan')) d), 'Nagpur|Sunita Shah|950000|Skyline|1|aadhaar', 'the owner: their details, and only documents that are still there');
select is((select count(*)::int from storage.objects where bucket_id = 'ids'), 0, 'the file itself can''t be read yet');
select is((select string_agg(doc_type::text, ',') from public.log_tenant_pdf(pg_temp.v('karan'))), 'aadhaar', 'the PDF names its documents');
select is((select count(*)::int from storage.objects where bucket_id = 'ids'), 1, 'now it can');
select is((select string_agg(action, ',' order by action) from public.audit_log
           where entity_id in (pg_temp.v('karan'), '0a000000-0000-4000-8000-0000000000d1') and action in ('tenant.pdf_downloaded', 'id.viewed')),
  'id.viewed,tenant.pdf_downloaded', 'both are written down');

-- ---------- the tables ----------
set local role postgres;
select ok((select bool_and(relrowsecurity and relforcerowsecurity) from pg_class where oid in ('public.rent_requests'::regclass, 'public.bill_events'::regclass, 'public.rent_proofs'::regclass)), 'row security is on and forced');
select is((select count(*)::int from information_schema.role_table_grants where table_name in ('rent_requests', 'bill_events', 'rent_proofs', 'bill_status', 'warden_cash') and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT'), 0, 'nobody writes to them directly');
select * from finish();
rollback;
