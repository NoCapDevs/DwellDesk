-- WhatsApp task 12: the founder page.
-- Spec: docs/specs/2026-12-26-wa-task-12-founder-page/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Local leftovers would be claimed and counted too.
update public.wa_messages set work_status = 'done' where work_status is not null;
update public.wa_messages set send_status = 'failed' where kind = 'alert';
update public.wa_messages set place_at = null, emailed_at = null;
update public.wa_settings set assistant_on = true, messages_on = true, people_limit = 250, approval_places = 30, emails_a_day = 300, email_on = false;
delete from vault.secrets where name = 'wa_webhook_key';
select vault.create_secret('test-wa-key-0123456789abcdef0123456789', 'wa_webhook_key');
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'Owner@c.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'warden@c.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'rahul@c.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f4', 'neha@c.test',   now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(n text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.k() returns text language sql as $$ select 'test-wa-key-0123456789abcdef0123456789' $$;
create function pg_temp.tn(n text) returns uuid language sql as $$ select current_setting('t.' || n)::uuid $$;
create function pg_temp.put(n text, v text) returns void language sql as $$ select set_config('t.' || n, v, true) $$;
create function pg_temp.bed(p_room text, p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = p_room and b.label = p_label and b.org_id = pg_temp.tn('org');
$$;

select pg_temp.as_user('f1');
select pg_temp.put('org', public.create_organization('Consent PG')::text);
select pg_temp.put('p1', public.create_property(pg_temp.tn('org'), 'Bandra', 'Mumbai', null)::text);
select pg_temp.put('p2', public.create_property(pg_temp.tn('org'), 'Powai', 'Mumbai', null)::text);
select public.add_rooms_bulk(pg_temp.tn('p1'), 'Floor 1', '[{"name":"101","beds":3}]'::jsonb);
select public.add_rooms_bulk(pg_temp.tn('p2'), 'Floor 1', '[{"name":"901","beds":2}]'::jsonb);
select pg_temp.put('rahul', public.add_tenant(pg_temp.bed('101', 'A'), 'Rahul Verma', '+919800000901', null, '2026-09-01', 900000)::text);
select pg_temp.put('bina', public.add_tenant(pg_temp.bed('101', 'B'), 'Bina Shah', '+919800000902', null, '2026-09-01', 900000)::text);
select pg_temp.put('link', public.tenant_link_token(pg_temp.tn('rahul')));
select pg_temp.as_admin();
update public.tenants set user_id = '00000000-0000-0000-0000-0000000000f3' where phone = '+919800000901' and org_id = pg_temp.tn('org');
insert into public.property_settings (property_id, org_id)
  values (pg_temp.tn('p1'), pg_temp.tn('org')), (pg_temp.tn('p2'), pg_temp.tn('org')) on conflict do nothing;
insert into public.memberships (org_id, user_id, role) values (pg_temp.tn('org'), '00000000-0000-0000-0000-0000000000f2', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, pg_temp.tn('p1') from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000f2';
insert into public.wa_identities (user_id, wa_id, linked_at, consent_at, active_property_id) values
  ('00000000-0000-0000-0000-0000000000f1', '919700000901', now(), now(), pg_temp.tn('p1')),
  ('00000000-0000-0000-0000-0000000000f2', '919700000902', now(), now(), pg_temp.tn('p1'));
insert into public.wa_pg_access (org_id, property_id, role, user_id) values
  (pg_temp.tn('org'), pg_temp.tn('p1'), 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (pg_temp.tn('org'), pg_temp.tn('p2'), 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (pg_temp.tn('org'), pg_temp.tn('p1'), 'warden', '00000000-0000-0000-0000-0000000000f2');

create function pg_temp.sw(p_col text, p_on boolean) returns void language plpgsql security definer as $$
begin
  execute format('update public.property_settings set %I = $1 where property_id = pg_temp.tn(''p1'')', 'whatsapp_' || p_col) using p_on;
end $$;
-- What arrives from a phone, claimed: its outcome.
create function pg_temp.msg(p_from text, p_body text, p_kind text default 'text') returns jsonb language plpgsql security definer as $$
declare v text := gen_random_uuid()::text;
begin
  update public.wa_messages set work_status = 'done' where work_status is not null and wa_id = p_from;
  perform public.wa_receive(pg_temp.k(), jsonb_build_array(jsonb_build_object('id', v, 'from', p_from, 'kind', p_kind, 'body', p_body)));
  perform pg_temp.put('last', (select id::text from public.wa_messages where wa_message_id = v));
  return (select c -> 'outcome' from jsonb_array_elements(public.wa_claim_inbound(pg_temp.k(), 50)) c where c ->> 'id' = current_setting('t.last'));
end $$;
-- A payment waiting for the owner; a complaint the warden is told about.
create function pg_temp.pay(n text) returns void language sql security definer as $$
  with i as (insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
      values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn('rahul'), 'one_off', public.today_ist() + 30, '00000000-0000-0000-0000-0000000000f2') returning id),
    l as (insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
      select pg_temp.tn('org'), id, pg_temp.tn('rahul'), 'one_off', 'Rent', 100000, '00000000-0000-0000-0000-0000000000f2' from i),
    r as (insert into public.rent_requests (org_id, property_id, tenancy_id, invoice_id, sent_at, cash_amount, cash_by, cash_at)
      select pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn('rahul'), id, now(), 100000, '00000000-0000-0000-0000-0000000000f2', now() from i returning id, invoice_id),
    p as (insert into public.bill_events (org_id, property_id, tenancy_id, invoice_id, request_id, kind, role, by_user, amount)
      select pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn('rahul'), invoice_id, id, 'to_owner', 'warden', '00000000-0000-0000-0000-0000000000f2', 100000 from r returning id) select pg_temp.put(n, id::text) from p $$;
create function pg_temp.complain(n text, p_status text default 'open') returns void language sql security definer as $$
  with c as (insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role, status, fixed_at)
    values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn('rahul'), 'wifi', 'Down', 'tenant', p_status::public.complaint_status, case when p_status = 'fixed' then now() end)
    returning id) select pg_temp.put(n, id::text) from c $$;
create function pg_temp.m(n text) returns public.wa_messages language sql security definer as $$
  select * from public.wa_messages where about_id = pg_temp.tn(n) and kind = 'alert' order by seq desc limit 1 $$;
create function pg_temp.st(n text) returns text language sql as $$ select (pg_temp.m(n)).send_status $$;
create function pg_temp.mins(n text) returns numeric language sql as $$ select round(extract(epoch from (pg_temp.m(n)).next_try_at - now()) / 60) $$;
create function pg_temp.claim() returns integer language sql security definer as $$ select jsonb_array_length(public.wa_claim_alerts_if(true, 50)) $$;
create function pg_temp.emails() returns jsonb language sql security definer as $$ select public.wa_claim_emails_if(true, 50) $$;
create function pg_temp.due(n text) returns void language sql security definer as $$
  update public.wa_messages set next_try_at = now() where about_id = pg_temp.tn(n) $$;
create function pg_temp.res(n text, p_result text, p_err text default '') returns text language sql as $$
  select public.wa_alert_result(pg_temp.k(), (pg_temp.m(n)).id, (pg_temp.m(n)).attempts::int, p_result, '', p_err) $$;
-- One more try that fails.
create function pg_temp.fails(n text) returns text language plpgsql as $$
begin
  perform pg_temp.due(n); perform pg_temp.claim();
  return pg_temp.res(n, 'retry', '503');
end $$;
create function pg_temp.finish_all() returns void language sql security definer as $$
  update public.wa_messages set send_status = 'failed', place_at = null, emailed_at = null where kind = 'alert' $$;

update public.properties set live_at = now() where org_id = pg_temp.tn('org');
insert into public.founders (user_id) values ('00000000-0000-0000-0000-0000000000f4') on conflict do nothing;
create function pg_temp.f() returns void language sql as $$ select pg_temp.as_user('f4') $$;
create function pg_temp.list(p_pg text default '', p_day date default null, p_type text default '') returns jsonb language sql as $$
  select public.founder_failed(p_pg, p_day, p_type, 1) $$;
create function pg_temp.row(n text) returns jsonb language sql as $$
  select r from jsonb_array_elements(pg_temp.list('Bandra') -> 'rows') r where r ->> 'id' = current_setting('t.' || n) $$;
create function pg_temp.mid(n text, p_as text) returns void language sql security definer as $$ select pg_temp.put(p_as, (pg_temp.m(n)).id::text) $$;

-- ---------- founders only ----------
select results_eq($$ select relname::text collate "default", relrowsecurity, relforcerowsecurity from pg_class where relname in ('founders', 'founder_log') order by 1 $$,
  $$ values ('founder_log', true, true), ('founders', true, true) $$, 'row-level security is forced');
create function pg_temp.refused(p_who text) returns integer language plpgsql as $$
declare q text; n integer := 0;
begin
  foreach q in array array['select public.founder_overview()', 'select public.founder_failed('''', null, '''', 1)', 'select public.founder_try_again(gen_random_uuid())',
    'select public.founder_not_understood()', 'select public.founder_pgs('''', 1)', 'select public.founder_switch(null, ''messages'', false)',
    'select * from public.founders', 'select * from public.founder_log', 'insert into public.founders (user_id) values (auth.uid())',
    'select * from public.wa_failures()', 'select public.require_founder()'] loop
    if p_who = 'anon' then perform set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
    else perform pg_temp.as_user(p_who); end if;
    begin execute q; exception when insufficient_privilege then n := n + 1; end;
  end loop;
  perform pg_temp.as_admin();
  return n;
end $$;
select is(pg_temp.refused('f1'), 11, 'an owner is refused everything');
select is(pg_temp.refused('f2'), 11, 'so is a warden');
select is(pg_temp.refused('f3'), 11, 'and a resident');
select is(pg_temp.refused('anon'), 11, 'and someone signed out');
select is((select count(*)::int from public.founder_log where founder_id <> '00000000-0000-0000-0000-0000000000f4' and created_at = now()), 0, 'which leaves no trace');
select is((select messages_on from public.wa_settings), true, 'and changes nothing');

-- ---------- switches ----------
select pg_temp.f();
select public.founder_switch(pg_temp.tn('p1'), p, true) from unnest(array['answers', 'actions', 'messages']) p;
select throws_ok(format($$ select public.founder_switch(%L, 'assistant', true) $$, pg_temp.tn('p1')), '22023', null, 'the whole assistant is not a switch of one PG');
select throws_ok($$ select public.founder_switch(null, 'answers', true) $$, '22023', null, 'nor answers of all');
select throws_ok($$ select public.founder_switch(gen_random_uuid(), 'answers', true) $$, 'P0002', null, 'an unknown PG');
select pg_temp.as_admin();
select is((select array[whatsapp_assistant, whatsapp_actions, whatsapp_messages] from public.property_settings where property_id = pg_temp.tn('p1')), array[true, true, true], 'one PG''s three');
select is((select whatsapp_assistant from public.property_settings where property_id = pg_temp.tn('p2')), false, 'and only that PG');
delete from public.property_settings where property_id = pg_temp.tn('p2');
select pg_temp.f();
select public.founder_switch(pg_temp.tn('p2'), 'answers', true);
select public.founder_switch(null, 'messages', false);
select is(public.founder_overview() ->> 'messages_on', 'false', 'all messages off');
select is(public.founder_overview() ->> 'assistant_on', 'true', 'only those');
select public.founder_switch(null, 'assistant', false);
select is(public.founder_overview() ->> 'assistant_on', 'false', 'the whole assistant off');
select public.founder_switch(null, 'assistant', true), public.founder_switch(null, 'messages', true);
select pg_temp.as_admin();
select is((select whatsapp_assistant from public.property_settings where property_id = pg_temp.tn('p2')), true, 'also for a PG with no settings yet');
select is((select jsonb_agg(details order by id) from public.founder_log where founder_id = '00000000-0000-0000-0000-0000000000f4' and property_id = pg_temp.tn('p2')),
  '[{"on": true, "part": "answers"}]'::jsonb, 'each change is recorded');
select is((select count(*)::int from public.founder_log where founder_id = '00000000-0000-0000-0000-0000000000f4' and action = 'switch'), 8, 'all of them');

-- ---------- failures ----------
update public.wa_settings set email_on = true;
select pg_temp.f();
select pg_temp.put('before', public.founder_overview()::text);
select pg_temp.as_admin();
select pg_temp.pay('ok'), pg_temp.pay('w1'), pg_temp.pay('w2');
select pg_temp.claim();
select pg_temp.res('ok', 'sent'), pg_temp.res('w1', 'retry', '503'), pg_temp.res('w2', 'stuck', '131026');
select pg_temp.mid('ok', 'mok'), pg_temp.mid('w1', 'm1'), pg_temp.mid('w2', 'm2');
select pg_temp.f();
select is(pg_temp.list('Bandra') -> 'count', '2'::jsonb, 'what failed, not what was sent');
select is(pg_temp.row('m1') - array['id', 'at'], '{"pg": "Bandra", "city": "Mumbai", "type": "payment_to_check", "to_role": "owner", "error": "503", "tries": 1, "email": "none", "can_retry": true}'::jsonb, 'one still being tried');
select is(pg_temp.row('m2') ->> 'email', 'waiting', 'one going by email');
select is((public.founder_overview() ->> 'failed_today')::int - (current_setting('t.before')::jsonb ->> 'failed_today')::int, 2, 'counted at the top');
select is(pg_temp.list('bandra', public.today_ist(), 'payment_to_check') -> 'count', '2'::jsonb, 'found by PG, day and type');
select is(pg_temp.list('bandra', public.today_ist() - 1) -> 'count', '0'::jsonb, 'not on another day');
select is(pg_temp.list('bandra', null, 'rent_due') -> 'count', '0'::jsonb, 'or as another type');
select is(pg_temp.list('Powai') -> 'count', '0'::jsonb, 'or at another PG');
select is(pg_temp.list('%') -> 'count', '0'::jsonb, 'the search is plain text');
select is(pg_temp.list()::text || public.founder_overview()::text || public.founder_pgs('', 1)::text ~ '9197000009|9198000009|Rahul|Verma|100000', false, 'no phone number, name or amount');
select pg_temp.as_admin();
select pg_temp.emails();
select public.wa_email_result(pg_temp.k(), pg_temp.tn('m2'), '');
select pg_temp.f();
select is(pg_temp.row('m2') ->> 'email', 'sent', 'the email went');
select is((public.founder_overview() ->> 'emails')::int, (current_setting('t.before')::jsonb ->> 'emails')::int + 1, 'and is counted');

-- ---------- try again ----------
select is(public.founder_try_again(pg_temp.tn('m1')), 'queued', 'try again');
select is(public.founder_try_again(pg_temp.tn('m1')), 'queued', 'twice');
select is(public.founder_try_again(pg_temp.tn('mok')), 'gone', 'not what was sent');
select is(public.founder_try_again(gen_random_uuid()), 'gone', 'or what is not there');
select pg_temp.as_admin();
select is(pg_temp.claim(), 1, 'goes once');
select pg_temp.f();
select is(public.founder_try_again(pg_temp.tn('m1')), 'busy', 'not while it is going');
select pg_temp.as_admin();
select pg_temp.res('w1', 'sent');
select is(pg_temp.claim(), 0, 'and never again');
select pg_temp.f();
select is(pg_temp.row('m1'), null, 'it is off the list');
select is(public.founder_try_again(pg_temp.tn('m2')), 'queued', 'one that was emailed can be tried on WhatsApp');
select pg_temp.as_admin();
update public.rent_requests set status = 'approved', decided_at = now(), decided_by = '00000000-0000-0000-0000-0000000000f1' where id = (select request_id from public.bill_events where id = pg_temp.tn('w2'));
update public.wa_messages set send_status = 'emailed' where id = pg_temp.tn('m2');
select pg_temp.f();
select is(public.founder_try_again(pg_temp.tn('m2')), 'gone', 'but not once it is dealt with');
select pg_temp.as_admin();
select is((select count(*)::int from public.founder_log where action = 'try_again' and message_id in (pg_temp.tn('m1'), pg_temp.tn('m2'))), 3, 'each one is recorded');

-- A message we couldn't answer.
select pg_temp.msg('919700000901', 'rent due');
select public.wa_inbound_done(pg_temp.k(), pg_temp.tn('last'), 1, false, 'crash', false, '');
select pg_temp.f();
select is(pg_temp.row('last') - array['id', 'at', 'pg', 'city', 'tries', 'email'], '{"type": "answer", "to_role": "owner", "error": "crash", "can_retry": true}'::jsonb, 'an unanswered message');
select is(pg_temp.list()::text ~ 'rent due', false, 'without what they wrote');
select is(public.founder_try_again(pg_temp.tn('last')), 'queued', 'is answered again');
select pg_temp.as_admin();
select is((select work_status from public.wa_messages where id = pg_temp.tn('last')), 'waiting', 'from the queue');
update public.wa_messages set work_status = 'failed', matched_as = 'rent_due', created_at = now() - interval '25 hours' where id = pg_temp.tn('last');
select pg_temp.f();
select is(public.founder_try_again(pg_temp.tn('last')), 'late', 'not after 24 hours, when WhatsApp refuses replies');
select pg_temp.as_admin();

-- ---------- not understood ----------
create function pg_temp.said(p_from text, p_body text, p_matched text) returns void language plpgsql security definer as $$
begin
  perform pg_temp.msg(p_from, p_body);
  perform public.wa_inbound_done(pg_temp.k(), pg_temp.tn('last'), 1, true, '', false, p_matched);
end $$;
select pg_temp.said('919700000901', 'Bijli ka bill??', ''), pg_temp.said('919700000902', 'bijli ka BILL', ''), pg_temp.said('919700000902', 'call +91 98200 12345 now', ''), pg_temp.said('919700000901', 'secretword due', 'rent_due');
select pg_temp.f();
select pg_temp.put('nu', (select jsonb_agg(x)::text from jsonb_array_elements(public.founder_not_understood()) x where x ->> 'pg' = 'Bandra'));
select is(jsonb_array_length(current_setting('t.nu')::jsonb), 2, 'alike ones together');
select ok(current_setting('t.nu')::jsonb @> '[{"times": 2, "pg": "Bandra"}]', 'and counted');
select ok(current_setting('t.nu')::jsonb @> '[{"text": "call (number hidden) now", "times": 1, "role": "warden"}]', 'phone numbers are hidden');
select is(current_setting('t.nu') ~ 'secretword|9198|9197', false, 'nothing that was understood, and no number');
select pg_temp.as_admin();
select is((select count(*)::int from public.founder_log where founder_id = '00000000-0000-0000-0000-0000000000f4' and action = 'read_not_understood'), 1, 'opening the list is recorded');

-- ---------- PGs ----------
select pg_temp.f();
select is((select r - array['id', 'in_7', 'out_7', 'in_30', 'out_30', 'failed'] from jsonb_array_elements(public.founder_pgs('bandra', 1) -> 'rows') r where r ->> 'id' = current_setting('t.p1')),
  '{"name": "Bandra", "city": "Mumbai", "answers": true, "actions": true, "messages": true, "owner": "connected", "warden": "connected"}'::jsonb, 'who is connected, and its switches');
select is((select array[(r ->> 'in_7')::int, (r ->> 'out_7')::int] from jsonb_array_elements(public.founder_pgs('bandra', 1) -> 'rows') r where r ->> 'id' = current_setting('t.p1')),
  array[5, 2], 'messages in and out');
select is((select r ->> 'warden' from jsonb_array_elements(public.founder_pgs('Powai', 1) -> 'rows') r where r ->> 'id' = current_setting('t.p2')), 'none', 'a PG with no warden');
select is(public.founder_pgs('no such pg', 1), '{"count": 0, "rows": []}'::jsonb, 'nothing found');

select * from finish();
rollback;
