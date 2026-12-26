-- WhatsApp task 10: the ten templates. One event, one message, to the right person.
-- Spec: docs/specs/2026-12-26-wa-task-10-messages/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(82);

-- Local leftovers would be claimed too.
update public.wa_messages set work_status = 'done' where work_status is not null;
update public.wa_settings set assistant_on = true, messages_on = true, email_on = false;
delete from vault.secrets where name = 'wa_webhook_key';
select vault.create_secret('test-wa-key-0123456789abcdef0123456789', 'wa_webhook_key');
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner@a.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'warden@a.test', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.k() returns text language sql as $$ select 'test-wa-key-0123456789abcdef0123456789' $$;
create function pg_temp.tn(n text) returns uuid language sql as $$ select current_setting('t.' || n)::uuid $$;
create function pg_temp.bed(p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = split_part(p_label, '-', 1) and b.label = split_part(p_label, '-', 2) and b.org_id = pg_temp.tn('org');
$$;
-- A new message from the owner ("o") or warden ("w"), claimed. p_pg: tapped on that PG's button.
create function pg_temp.msg(p_who text, p_pg text default null) returns uuid language plpgsql security definer as $$
declare v_wa text := '9197000008' || case p_who when 'o' then '01' else '02' end; v uuid;
begin
  update public.wa_messages set work_status = 'done' where work_status is not null and wa_id = v_wa;
  v := gen_random_uuid();
  perform public.wa_receive(pg_temp.k(), jsonb_build_array(jsonb_build_object('id', v, 'from', v_wa,
    'kind', case when p_pg is null then 'text' else 'button' end,
    'body', case when p_pg is null then 'x' else 'do:x@' || pg_temp.tn(p_pg) end)));
  perform public.wa_claim_inbound(pg_temp.k(), 50);
  return (select id from public.wa_messages where wa_message_id = v::text);
end;
$$;
create function pg_temp.ask(p_msg uuid, p_tenancy uuid, p_amount bigint) returns jsonb language sql as $$
  select public.wa_ask_action(pg_temp.k(), p_msg, 'record_cash', jsonb_build_object('tenancy_id', p_tenancy, 'amount', p_amount));
$$;
-- Ask and keep the id as t.<n>.
create function pg_temp.asked(n text, p_who text, p_amount bigint default 600000) returns void language sql as $$
  select set_config('t.' || n, pg_temp.ask(pg_temp.msg(p_who), pg_temp.tn('rahul'), p_amount) ->> 'id', true);
$$;
create function pg_temp.run(p_msg uuid, n text, p_yes boolean default true) returns jsonb language sql as $$
  select public.wa_run_action(pg_temp.k(), p_msg, pg_temp.tn(n), p_yes);
$$;
create function pg_temp.tap(p_who text, n text, p_yes boolean default true, p_pg text default 'p1') returns text language sql as $$
  select pg_temp.run(pg_temp.msg(p_who, p_pg), n, p_yes) ->> 'status';
$$;
create function pg_temp.pays() returns integer language sql as $$
  select count(*)::integer from public.payments where org_id = pg_temp.tn('org');
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.org', public.create_organization('Message PG')::text, true);
select set_config('t.p1', public.create_property(pg_temp.tn('org'), 'Bandra', 'Mumbai', null)::text, true);
select set_config('t.p2', public.create_property(pg_temp.tn('org'), 'Powai', 'Mumbai', null)::text, true);
select public.add_rooms_bulk(pg_temp.tn('p1'), 'Floor 1', '[{"name":"204","beds":2}]'::jsonb);
select public.add_rooms_bulk(pg_temp.tn('p2'), 'Floor 9', '[{"name":"901","beds":1}]'::jsonb);
select set_config('t.rahul', public.add_tenant(pg_temp.bed('204-A'), 'Rahul Verma', '+919800000801', null, '2026-09-01', 900000)::text, true);
select set_config('t.other', public.add_tenant(pg_temp.bed('901-A'), 'Other Pg', '+919800000802', null, '2026-09-01', 900000)::text, true);
select pg_temp.as_admin();
insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  select p, pg_temp.tn('org'), true from unnest(array[pg_temp.tn('p1'), pg_temp.tn('p2')]) p
  on conflict (property_id) do update set whatsapp_assistant = true;
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
insert into public.memberships (org_id, user_id, role) values (pg_temp.tn('org'), '00000000-0000-0000-0000-0000000000f2', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, pg_temp.tn('p1') from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000f2';
insert into public.wa_identities (user_id, wa_id, linked_at, consent_at, active_property_id) values
  ('00000000-0000-0000-0000-0000000000f1', '919700000801', now(), now(), pg_temp.tn('p1')),
  ('00000000-0000-0000-0000-0000000000f2', '919700000802', now(), now(), pg_temp.tn('p1'));
insert into public.wa_pg_access (org_id, property_id, role, user_id) values
  (pg_temp.tn('org'), pg_temp.tn('p1'), 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (pg_temp.tn('org'), pg_temp.tn('p2'), 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (pg_temp.tn('org'), pg_temp.tn('p1'), 'warden', '00000000-0000-0000-0000-0000000000f2');

insert into public.profiles (id, full_name) values
  ('00000000-0000-0000-0000-0000000000f1', 'Meera Shah'), ('00000000-0000-0000-0000-0000000000f2', 'Suresh Patil')
  on conflict (id) do update set full_name = excluded.full_name;
create function pg_temp.owner() returns void language sql as $$ select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1') $$;
create function pg_temp.warden() returns void language sql as $$ select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2') $$;
-- What was queued about one thing: "cash_approval>owner".
create function pg_temp.q(p_about uuid) returns text language sql as $$
  select string_agg(m.template || '>' || case when m.tenancy_id is not null then 'resident'
    when i.wa_id = '919700000801' then 'owner' else 'warden' end, ',' order by m.seq)
  from public.wa_messages m left join public.wa_identities i on i.id = m.identity_id
  where m.kind = 'alert' and m.about_id = p_about $$;
create function pg_temp.st(p_about uuid, p_template text) returns text language sql as $$
  select send_status from public.wa_messages where about_id = p_about and template = p_template order by seq desc limit 1 $$;
create function pg_temp.claim() returns jsonb language sql as $$ select public.wa_claim_alerts_if(true, 50) $$;
create function pg_temp.due() returns void language sql as $$
  update public.wa_messages set next_try_at = now() where kind = 'alert' and send_status in ('queued', 'reserved') $$;
create function pg_temp.put(n text, v uuid) returns void language sql as $$ select set_config('t.' || n, v::text, true) $$;
create function pg_temp.pay(n text, p_amount bigint default 600000) returns void language plpgsql as $$
begin
  perform pg_temp.warden();
  perform pg_temp.put(n, public.record_payment(pg_temp.tn('rahul'), p_amount, 'cash', null, public.today_ist()));
  perform pg_temp.as_admin();
end $$;
create function pg_temp.decided(n text, p_ok boolean) returns void language plpgsql as $$
begin
  perform pg_temp.owner();
  perform public.decide_payment(pg_temp.tn(n), p_ok, 'Amount is wrong');
  perform pg_temp.as_admin();
end $$;
update public.wa_messages set send_status = 'failed' where kind = 'alert';
select pg_temp.owner();
select set_config('t.link', public.tenant_link_token(pg_temp.tn('rahul')), true);
select pg_temp.put('bina', public.add_tenant(pg_temp.bed('204-B'), 'Bina Shah', '+919800000803', null, '2026-09-01', 800000));
select pg_temp.as_admin();
create function pg_temp.proof(n text, p_ref text) returns void language sql as $$
  select pg_temp.put(n, public.tenant_submit_payment(current_setting('t.link'), 950000, p_ref, public.today_ist())) $$;
create function pg_temp.agree() returns void language sql as $$
  insert into public.wa_residents (tenant_id, org_id, notice_version) select tenant_id, org_id, '2026-12-26' from public.tenancies where id = pg_temp.tn('rahul') $$;

-- ---------- residents get nothing until they agree ----------
select pg_temp.pay('a0');
select is(pg_temp.q(pg_temp.tn('a0')), 'cash_approval>owner', 'a warden''s entry: the owner');
select pg_temp.decided('a0', true);
select is(pg_temp.q(pg_temp.tn('a0')), 'cash_approval>owner', 'approved: nothing to a resident who hasn''t agreed');
select pg_temp.agree();
update public.wa_residents set agreed_at = now() + interval '1 second';
select is(public.wa_find_missing_alerts(), 0, 'nor later about what happened before they agreed');
update public.wa_residents set agreed_at = now();
update public.payments set decided_at = now() - interval '1 hour' where id = pg_temp.tn('a0');

-- ---------- payments ----------
select pg_temp.pay('a1'), pg_temp.pay('a2');
select pg_temp.decided('a1', true), pg_temp.decided('a2', false);
select is(pg_temp.q(pg_temp.tn('a1')), 'cash_approval>owner,payment_approved>resident', 'approved: the resident');
select is(pg_temp.q(pg_temp.tn('a2')), 'cash_approval>owner,cash_sent_back>warden', 'sent back: the warden who wrote it, not the resident');
select pg_temp.pay('a3');
select pg_temp.decided('a3', true), pg_temp.decided('a3', false);
select is(pg_temp.q(pg_temp.tn('a3')), 'cash_approval>owner,payment_approved>resident,cash_sent_back>warden', 'approved, then undone on the web: the warden');
select pg_temp.proof('u1', '412345678901'), pg_temp.proof('u2', '412345678902');
select pg_temp.decided('u1', true), pg_temp.decided('u2', false);
select is(pg_temp.q(pg_temp.tn('u1')), 'proof_approval>owner,payment_approved>resident', 'a UPI reference: the owner, then the resident');
select is(pg_temp.q(pg_temp.tn('u2')), 'proof_approval>owner,payment_sent_back>resident', 'sent back: the resident');
select pg_temp.owner();
select pg_temp.put('own', public.record_payment(pg_temp.tn('rahul'), 100000, 'cash', null, public.today_ist()));
select pg_temp.as_admin();
select is(pg_temp.q(pg_temp.tn('own')), 'payment_approved>resident', 'the owner''s own entry: only the resident');
select pg_temp.warden();
select pg_temp.put('h', public.record_cash_handover(pg_temp.tn('p1'), public.today_ist(), jsonb_build_array(
  jsonb_build_object('tenancy_id', pg_temp.tn('rahul'), 'amount', 200000), jsonb_build_object('tenancy_id', pg_temp.tn('bina'), 'amount', 300000)), ''));
select pg_temp.as_admin();
set constraints all immediate;
select is(pg_temp.q(pg_temp.tn('h')), 'cash_approval>owner', 'a handover is one message');
select is((select count(*) from public.wa_messages m join public.payments p on p.id = m.about_id where p.handover_id = pg_temp.tn('h')), 0::bigint, 'and none for its entries');
select is(public.wa_params('cash_approval', pg_temp.tn('h')) - 'pg', '{"by":"Suresh Patil","handover":true,"method":"cash","amount":500000,"count":2}'::jsonb, 'how much, from how many residents');
select is(public.wa_params('cash_approval', pg_temp.tn('a1')), jsonb_build_object('pg', 'Bandra', 'name', 'Rahul Verma', 'room', '204',
  'amount', 600000, 'method', 'cash', 'upi_ref', null, 'reason', null, 'by', 'Suresh Patil'), 'and for one entry');

-- ---------- once ----------
select is(public.wa_find_missing_alerts(), 0, 'the search finds nothing new');
select is(public.wa_alert_for('payment_approved', pg_temp.tn('a1')), 0, 'and asking again does nothing');
update public.payments set status = 'confirmed' where id = pg_temp.tn('a1');
select is(pg_temp.q(pg_temp.tn('a1')), 'cash_approval>owner,payment_approved>resident', 'nor saving it twice');

-- ---------- sending ----------
select set_config('t.c', pg_temp.claim()::text, true);
create function pg_temp.sent(p_about uuid) returns jsonb language sql as $$
  select jsonb_agg(c order by c ->> 'template') from jsonb_array_elements(current_setting('t.c')::jsonb) c where c ->> 'about' = p_about::text $$;
select is((select string_agg(c ->> 'template', ',') from jsonb_array_elements(pg_temp.sent(pg_temp.tn('a1'))) c), 'payment_approved', 'approved before it was sent: the owner isn''t asked');
select is(pg_temp.st(pg_temp.tn('a1'), 'cash_approval'), 'skipped', 'and it is noted');
select is(pg_temp.sent(pg_temp.tn('a1')) -> 0 ->> 'to', '919800000801', 'to the resident''s phone on file');
select is(length(pg_temp.sent(pg_temp.tn('a1')) -> 0 ->> 'code'), 32, 'with a code for its button');
select is(pg_temp.sent(pg_temp.tn('h')) -> 0 -> 'code', 'null'::jsonb, 'only where there is a View button');
select is((select count(*) from public.wa_view_codes c where convert_to(pg_temp.sent(pg_temp.tn('a1')) -> 0 ->> 'code', 'UTF8') = c.code_hash), 0::bigint, 'the code itself isn''t kept');
select is(current_setting('t.c')::jsonb -> 0 ->> 'template', 'cash_approval', 'approvals go first');

-- ---------- rent ----------
select is((select count(distinct public.wa_rent_day(gen_random_uuid())) from generate_series(1, 200)), 3::bigint, 'residents are spread over three days');
update public.payments set status = 'rejected', decided_at = coalesce(decided_at, now()), decided_by = '00000000-0000-0000-0000-0000000000f1', reject_reason = 'x' where org_id = pg_temp.tn('org');
update public.wa_messages set send_status = 'failed' where kind = 'alert';
create function pg_temp.bill(p_due integer) returns uuid language plpgsql as $$
declare v uuid;
begin
  delete from public.wa_messages where template = 'rent_due';
  delete from public.invoice_lines where invoice_id = nullif(current_setting('t.bill', true), '')::uuid;
  delete from public.invoices where id = nullif(current_setting('t.bill', true), '')::uuid;
  insert into public.invoices (org_id, property_id, tenancy_id, kind, period_from, period_to, due_date, created_by)
  values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn('rahul'), 'rent', '2026-12-01', '2026-12-31', public.today_ist() + p_due, '00000000-0000-0000-0000-0000000000f1') returning id into v;
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
  values (pg_temp.tn('org'), v, pg_temp.tn('rahul'), 'rent', 'Rent', 950000, '00000000-0000-0000-0000-0000000000f1');
  perform pg_temp.put('bill', v);
  return v;
end $$;
alter table public.invoice_lines disable trigger user;
alter table public.invoices disable trigger user;
create function pg_temp.rent(p_due integer) returns integer language plpgsql as $$
begin perform pg_temp.bill(p_due); return public.wa_find_missing_alerts(); end $$;
select is(pg_temp.rent(10), 0, 'a bill due in 10 days: not yet');
select is(pg_temp.rent(3 - public.wa_rent_day(pg_temp.tn('rahul'))), 1, 'on the resident''s own day: sent');
select is(public.wa_find_missing_alerts(), 0, 'once');
select is(pg_temp.rent(4 - public.wa_rent_day(pg_temp.tn('rahul'))), 0, 'not the day before it');
select is(pg_temp.rent(0), 1, 'made on the due date: the same day');
select is(pg_temp.rent(-1), 0, 'never after it');
select pg_temp.rent(0);
select is(public.wa_params('rent_due', pg_temp.tn('bill')) - 'pg', jsonb_build_object('name', 'Rahul Verma', 'amount', 950000, 'month', '2026-12-01', 'date', public.today_ist()), 'the bill');
select pg_temp.owner();
select public.record_payment(pg_temp.tn('rahul'), 300000, 'cash', null, public.today_ist());
select pg_temp.as_admin();
select is((select c -> 'params' ->> 'amount' from jsonb_array_elements(pg_temp.claim()) c where c ->> 'template' = 'rent_due'), '650000', 'part paid before sending: what is left');
select pg_temp.pay('full', 650000);
select pg_temp.due();
select pg_temp.claim();
select is(pg_temp.st(pg_temp.tn('bill'), 'rent_due'), 'skipped', 'the rest waits for the owner''s OK: not sent');
select pg_temp.decided('full', false);
select is(public.wa_find_missing_alerts(), 1, 'sent back: rent is due again');
select pg_temp.pay('full2', 650000);
select pg_temp.decided('full2', true);
select pg_temp.due();
select pg_temp.claim();
select is(pg_temp.st(pg_temp.tn('bill'), 'rent_due'), 'skipped', 'paid: not sent');

-- ---------- complaints ----------
select pg_temp.put('c1', public.tenant_raise_complaint(current_setting('t.link'), 'plumbing', 'Geyser not working'));
select is(pg_temp.q(pg_temp.tn('c1')), 'complaint_new>warden', 'a complaint: the warden');
select is(public.wa_params('complaint_new', pg_temp.tn('c1')), '{"pg":"Bandra","name":"Rahul Verma","room":"204","note":"Geyser not working"}'::jsonb, 'in the resident''s words');
select pg_temp.warden();
select pg_temp.put('c2', public.staff_raise_complaint(pg_temp.tn('rahul'), 'wifi', 'Slow'));
select pg_temp.as_admin();
select is(pg_temp.q(pg_temp.tn('c2')), null, 'the warden isn''t told about their own');
update public.complaints set opened_at = now() - interval '47 hours 59 minutes' where id in (pg_temp.tn('c1'), pg_temp.tn('c2'));
update public.wa_messages set dedupe_key = 'complaint_new:' || public.wa_event('complaint_new', about_id) || ':' || split_part(dedupe_key, ':', 4) where about_id = pg_temp.tn('c1');
update public.wa_identities set alerts_since = now() - interval '10 days';
update public.wa_pg_access set created_at = now() - interval '10 days';
select public.wa_find_missing_alerts();
select is(pg_temp.st(pg_temp.tn('c1'), 'complaint_late'), null, 'not late yet');
update public.complaints set opened_at = now() - interval '48 hours' where id = pg_temp.tn('c2');
select public.wa_find_missing_alerts();
select is(pg_temp.q(pg_temp.tn('c2')), 'complaint_late>owner', '48 hours: the owner');
select public.wa_find_missing_alerts();
select is(pg_temp.q(pg_temp.tn('c2')), 'complaint_late>owner', 'once');
select pg_temp.warden();
select public.update_complaint(pg_temp.tn('c1'), 'fixed', 'Done');
select pg_temp.as_admin();
select is(pg_temp.q(pg_temp.tn('c1')), 'complaint_new>warden,complaint_fixed>resident', 'fixed: the resident');

-- ---------- the resident's two buttons ----------
create function pg_temp.rmsg(p_body text, p_kind text default 'button') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  update public.wa_messages set work_status = 'done' where work_status is not null;
  perform public.wa_receive(pg_temp.k(), jsonb_build_array(jsonb_build_object('id', v, 'from', '919800000801', 'kind', p_kind, 'body', p_body)));
  perform public.wa_claim_inbound(pg_temp.k(), 50);
  return (select id from public.wa_messages where wa_message_id = v::text);
end $$;
create function pg_temp.rtap(p_do text, n text) returns text language plpgsql as $$
begin return public.wa_resident_tap(pg_temp.k(), pg_temp.rmsg(p_do || ':' || pg_temp.tn(n) || '@' || pg_temp.tn('p1'))); end $$;
select is(pg_temp.rtap('works', 'c1'), 'thanks', 'Yes, fixed');
select pg_temp.rtap('works', 'c1');
select is((select count(*) from public.audit_log where entity_id = pg_temp.tn('c1') and action = 'complaint.confirmed' and channel = 'whatsapp'), 1::bigint, 'is noted once');
select set_config('t.m', pg_temp.rmsg('notfixed:' || pg_temp.tn('c1') || '@' || pg_temp.tn('p1'))::text, true);
select is(public.wa_resident_tap(pg_temp.k(), pg_temp.tn('m')), 'reopened', 'Not fixed: open again');
select is(public.wa_resident_tap(pg_temp.k(), pg_temp.tn('m')), 'reopened', 'a retry of the same tap changes nothing');
select results_eq($$ select status::text, reopened, opened_by from public.complaints where id = pg_temp.tn('c1') $$, $$ values ('open', 1, 'tenant') $$, 'reopened once, by the resident');
select is((select channel from public.complaint_updates where complaint_id = pg_temp.tn('c1') and status = 'open' and note is not null), 'whatsapp', 'on WhatsApp');
select is(pg_temp.st(pg_temp.tn('c1'), 'complaint_new'), 'queued', 'and the warden hears again');
select is(pg_temp.rtap('notfixed', 'c1'), 'open', 'a second tap');
update public.complaints set status = 'fixed', fixed_at = now() - interval '73 hours' where id = pg_temp.tn('c1');
select is(pg_temp.rtap('notfixed', 'c1'), 'too_late', 'after three days');
select pg_temp.owner();
select pg_temp.put('cx', public.staff_raise_complaint(pg_temp.tn('other'), 'wifi', 'Other'));
select pg_temp.as_admin();
select set_config('t.m', pg_temp.rmsg('works:' || pg_temp.tn('cx') || '@' || pg_temp.tn('p2'))::text, true);
select is((select outcome ->> 'result' from public.wa_messages where id = pg_temp.tn('m')), 'resident', 'someone else''s complaint: only the link to their own page');
select is(public.wa_resident_tap(pg_temp.k(), pg_temp.tn('m')), 'gone', 'and nothing happens to it');

-- ---------- residents can't ask ----------
select set_config('t.m', pg_temp.rmsg('rent due', 'text')::text, true);
select results_eq($$ select outcome ->> 'result', body, identity_id from public.wa_messages where id = pg_temp.tn('m') $$, $$ values ('resident', null::text, null::uuid) $$, 'what they typed isn''t kept');
select is(length(public.wa_resident_code(pg_temp.k(), pg_temp.tn('m'))), 32, 'a link to their page');
select is(public.wa_reserve_reply(pg_temp.k(), pg_temp.tn('m'), 'secret link') ->> 'ok', 'true', 'is sent');
select is((select body from public.wa_messages where reply_to = pg_temp.tn('m')), null, 'without keeping it');
select set_config('t.m2', pg_temp.rmsg('hello??', 'text')::text, true);
select is(public.wa_reserve_reply(pg_temp.k(), pg_temp.tn('m2'), 'x') ->> 'reason', 'daily_limit', 'once a day');
select set_config('t.m2', pg_temp.rmsg('works:' || pg_temp.tn('c1') || '@' || pg_temp.tn('p1'))::text, true);
select is(public.wa_reserve_reply(pg_temp.k(), pg_temp.tn('m2'), 'x') ->> 'ok', 'true', 'a button is always answered');

-- ---------- Mark fixed, in one tap ----------
create function pg_temp.fix(p_msg uuid, n text) returns text language sql as $$ select public.wa_fix_complaint(pg_temp.k(), p_msg, pg_temp.tn(n)) ->> 'status' $$;
select set_config('t.m', pg_temp.msg('w', 'p1')::text, true);
select is(pg_temp.fix(pg_temp.tn('m'), 'c2'), 'saved', 'Mark fixed');
select is(pg_temp.fix(pg_temp.tn('m'), 'c2'), 'saved', 'a retry of the same tap');
select is(pg_temp.fix(pg_temp.msg('w', 'p1'), 'c2'), 'already_saved', 'a second tap');
select is((select count(*) from public.complaint_updates where complaint_id = pg_temp.tn('c2') and status = 'fixed' and channel = 'whatsapp'), 1::bigint, 'marked once');
select is(pg_temp.fix(pg_temp.msg('w', 'p1'), 'cx'), 'stale', 'not another PG''s');

-- ---------- View ----------
create function pg_temp.code(p_template text, p_user text) returns text language sql as $$
  select public.wa_new_code(m.id) from public.wa_messages m left join public.wa_identities i on i.id = m.identity_id
  where m.kind = 'alert' and m.template = p_template and (p_user is null or i.user_id = p_user::uuid) and m.org_id = pg_temp.tn('org') order by m.seq desc limit 1 $$;
select set_config('t.vo', pg_temp.code('complaint_late', null), true), set_config('t.vr', pg_temp.code('payment_approved', null), true);
create function pg_temp.view(n text) returns jsonb language sql as $$ select public.wa_open_view(current_setting('t.' || n)) $$;
set local role anon;
select is(pg_temp.view('vo'), '{"state":"sign_in"}'::jsonb, 'an owner''s code needs sign-in');
select is(pg_temp.view('vr') ->> 'token', current_setting('t.link'), 'a resident''s opens their page');
select is(public.wa_open_view(repeat('A', 32)), '{"state":"gone"}'::jsonb, 'a made-up code');
select is(public.wa_open_view(null), '{"state":"gone"}'::jsonb, 'no code');
select pg_temp.warden();
select is(pg_temp.view('vo'), '{"state":"other"}'::jsonb, 'someone else''s code');
select pg_temp.owner();
select is(pg_temp.view('vo') - 'about', jsonb_build_object('state', 'staff', 'role', 'owner', 'property_id', pg_temp.tn('p1'), 'template', 'complaint_late'), 'the owner');
select pg_temp.as_admin();
insert into public.tenant_links (org_id, tenancy_id, version, token_hash, created_by, created_at, revoked_at)
  values (pg_temp.tn('org'), pg_temp.tn('rahul'), 99, '\x99', '00000000-0000-0000-0000-0000000000f1', now(), clock_timestamp());
select is(pg_temp.view('vr'), '{"state":"gone"}'::jsonb, 'the private link was cancelled: so is the code');
delete from public.tenant_links where version = 99;
update public.tenants set phone = '+919800000899' where phone = '+919800000801';
select is(pg_temp.view('vr'), '{"state":"gone"}'::jsonb, 'a new number: the old phone''s codes stop');
update public.tenants set phone = '+919800000801' where phone = '+919800000899';
update public.wa_view_codes set expires_at = now() - interval '1 second';
select is(pg_temp.view('vr'), '{"state":"gone"}'::jsonb, 'after 30 days');
select public.wa_purge_old_text();
select is((select count(*) from public.wa_view_codes), 0::bigint, 'and then it is deleted');

-- ---------- stopping ----------
select pg_temp.pay('z');
select pg_temp.decided('z', true);
update public.wa_residents set stopped_at = now();
select pg_temp.claim();
select is(pg_temp.st(pg_temp.tn('z'), 'payment_approved'), 'failed', 'stopped just before sending: nothing goes');
select is(public.wa_find_missing_alerts(), 0, 'nor later');

-- ---------- closed to everyone else ----------
select results_eq($$ select relname::text collate "default", relrowsecurity, relforcerowsecurity from pg_class where relname in ('wa_residents', 'wa_view_codes') order by 1 $$,
  $$ values ('wa_residents', true, true), ('wa_view_codes', true, true) $$, 'row-level security is forced');
select is((select count(*) from (values ('wa_residents'), ('wa_view_codes')) t(n), (values ('anon'), ('authenticated')) r(role), (values ('select'), ('insert'), ('update'), ('delete')) p(x)
           where has_table_privilege(r.role, 'public.' || t.n, p.x)), 0::bigint, 'nobody reads or writes them');
select is((select count(*) from pg_proc f, (values ('anon'), ('authenticated')) r(role) where f.pronamespace = 'public'::regnamespace
           and f.proname in ('wa_new_code', 'complaint_opened', 'reopen_complaint_for', 'wa_rent_day', 'wa_params', 'wa_queue_alert', 'wa_queue_resident', 'stay_token', 'wa_event', 'wa_alert_for')
           and has_function_privilege(r.role, f.oid, 'execute')), 0::bigint, 'the helpers are internal');
select throws_ok($$ select public.wa_resident_code('no', pg_temp.tn('m')) $$, '42501', 'Not allowed', 'a link needs the key');
select throws_ok($$ select public.wa_resident_tap('no', pg_temp.tn('m')) $$, '42501', 'Not allowed', 'so does a tap');
select throws_ok($$ select public.wa_fix_complaint('no', pg_temp.tn('m'), pg_temp.tn('c1')) $$, '42501', 'Not allowed', 'and Mark fixed');

select * from finish();
rollback;
