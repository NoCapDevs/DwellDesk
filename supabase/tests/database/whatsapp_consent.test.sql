-- WhatsApp task 11: consent, off switches, daily limit and email.
-- Spec: docs/specs/2026-12-26-wa-task-11-consent-limits/spec.md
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

-- ---------- switches ----------
select is((select array[whatsapp_assistant, whatsapp_actions, whatsapp_messages] from public.property_settings where property_id = pg_temp.tn('p1')),
  array[false, false, false], 'a new PG starts with all three off');
select pg_temp.as_user('f1');
select throws_ok($$ update public.property_settings set whatsapp_actions = true $$, '42501', null, 'owners cannot change actions');
select throws_ok($$ update public.property_settings set whatsapp_messages = true $$, '42501', null, 'or messages');
select throws_ok($$ select * from public.wa_settings $$, '42501', null, 'or see the settings for all PGs');
select pg_temp.as_admin();
select is((select array[relrowsecurity, relforcerowsecurity] from pg_class where relname = 'wa_settings'), array[true, true], 'row-level security is forced');

select is(pg_temp.msg('919700000901', 'hi') ->> 'result', 'paused', 'answers off: paused');
select pg_temp.sw('messages', true);
select pg_temp.pay('s0');
select is(pg_temp.st('s0'), 'queued', 'messages work on their own');
select is(pg_temp.msg('919700000901', 'hi') ->> 'result', 'paused', 'and answers stay off');
select pg_temp.sw('messages', false);
select is(pg_temp.claim(), 0, 'messages off: what waits is held');
select pg_temp.pay('s1');
select is(pg_temp.st('s1'), null, 'and nothing new is queued');
select pg_temp.sw('assistant', true);
select is(pg_temp.msg('919700000901', 'hi') ->> 'result', 'known', 'answers on');
select is(pg_temp.msg('919700000901', 'hi') ->> 'actions', 'false', 'actions still off, and the app is told');
select is(public.wa_ask_action(pg_temp.k(), pg_temp.tn('last'), 'record_cash', jsonb_build_object('tenancy_id', pg_temp.tn('rahul'), 'amount', 100000)), null, 'the database refuses to start one');
select is(public.wa_decide(pg_temp.k(), pg_temp.tn('last'), 'resident', gen_random_uuid(), 'approve', null), null, 'or to approve');
select is(public.wa_fix_complaint(pg_temp.k(), pg_temp.tn('last'), gen_random_uuid()), null, 'or to mark a complaint fixed');
select is(public.wa_run_action(pg_temp.k(), pg_temp.tn('last'), gen_random_uuid(), true), null, 'or to confirm');
select isnt(public.wa_answer(pg_temp.k(), pg_temp.tn('last'), 'today', null, null), null, 'answers work');
select pg_temp.sw('actions', true);
select is(pg_temp.msg('919700000901', 'hi') ->> 'actions', 'true', 'actions on');
select is(public.wa_decide(pg_temp.k(), pg_temp.tn('last'), 'resident', gen_random_uuid(), 'approve', null) ->> 'status', 'stale', 'and they work');
select pg_temp.pay('s2');
select is(pg_temp.st('s2'), null, 'no message while messages are off');
select pg_temp.sw('messages', true);
select ok(public.wa_find_missing_alerts() > 0, 'back on: what still waits is found');
select is(pg_temp.st('s2'), 'queued', 'and queued');
update public.wa_settings set messages_on = false;
select pg_temp.due('s2');
select is(pg_temp.claim(), 0, 'all messages off: none for any PG');
update public.wa_settings set messages_on = true, assistant_on = false;
select pg_temp.due('s2');
select is(pg_temp.claim(), 0, 'the whole assistant off: no messages');
select is(pg_temp.msg('919700000901', 'hi') ->> 'result', 'paused', 'and everyone gets "paused"');
select is((select body from public.wa_messages where id = pg_temp.tn('last')), 'hi', 'but the message is saved');
select pg_temp.as_user('f1');
select throws_ok(format($$ select public.start_wa_link(%L) $$, pg_temp.tn('p1')), '55000', null, 'nobody can connect meanwhile');
select pg_temp.as_admin();
update public.wa_settings set assistant_on = true;
select pg_temp.due('s2');
select is(pg_temp.claim() > 0, true, 'on again: it goes');
select pg_temp.finish_all();

-- ---------- residents agree ----------
update public.properties set live_at = now() where id = pg_temp.tn('p1');
select pg_temp.as_user('f1');
select pg_temp.put('inv', public.create_bed_link(pg_temp.bed('101', 'C'), public.today_ist(), 900000, 0, '{}', null, null)::text);
select pg_temp.as_user('f4');
select pg_temp.put('neha', public.join_bed(current_setting('t.inv'), 'Neha Joshi', '+919800000903', '', '', 'Sunita', 'Mother',
  '+919700000903', 'aadhaar', '2026-12-14', true) ->> 'tenancy_id');
select pg_temp.as_admin();
create function pg_temp.agreed(n text) returns boolean language sql security definer as $$
  select exists (select 1 from public.wa_residents r join public.tenancies t on t.tenant_id = r.tenant_id where t.id = pg_temp.tn(n) and r.stopped_at is null) $$;
select is(pg_temp.agreed('neha'), false, 'joining without the box: not agreed');
select pg_temp.complain('c0', 'fixed');
select is(pg_temp.st('c0'), null, 'and one who never agreed gets nothing');
set local role anon;
select is(public.tenant_whatsapp(current_setting('t.link')), '{"on": false, "sending": true, "number_end": "901"}'::jsonb, 'their page shows it is off');
select is(public.tenant_whatsapp('nope'), null, 'a wrong link shows nothing');
select throws_ok($$ select public.tenant_set_whatsapp('nope', true, '2026-12-26') $$, 'P0002', null, 'and changes nothing');
select throws_ok($$ select * from public.wa_residents $$, '42501', null, 'the list is closed');
select throws_ok($$ select public.wa_set_phone('919800000901', true) $$, '42501', null, 'nobody turns on another''s phone');
select public.tenant_set_whatsapp(current_setting('t.link'), true, '2026-12-26');
select pg_temp.as_admin();
select is(pg_temp.agreed('rahul'), true, 'the switch on their page');
select is((select r.notice_version from public.wa_residents r join public.tenancies t on t.tenant_id = r.tenant_id where t.id = pg_temp.tn('rahul')), '2026-12-26', 'keeps which wording');
select is((select count(*)::int from public.audit_log where org_id = pg_temp.tn('org') and action = 'whatsapp.agreed'), 1, 'and is recorded');
select pg_temp.finish_all();
select pg_temp.complain('c1', 'fixed');
select is(pg_temp.st('c1'), 'queued', 'now they get messages');

-- ---------- residents stop ----------
select is(pg_temp.msg('919800000901', ' Stop ') ->> 'result', 'resident_off', 'STOP from a resident');
select is(pg_temp.agreed('rahul'), false, 'stops at once');
select is(pg_temp.claim(), 0, 'and what was waiting is not sent');
select is((pg_temp.m('c1')).error, 'stopped', 'but dropped');
select is((select channel from public.audit_log where org_id = pg_temp.tn('org') and action = 'whatsapp.stopped'), 'whatsapp', 'recorded, with where');
select is(public.wa_reserve_reply(pg_temp.k(), pg_temp.tn('last'), 'off') ->> 'ok', 'true', 'they are told');
select is(pg_temp.msg('919800000901', 'START') ->> 'result', 'resident_on', 'START');
select is(public.wa_reserve_reply(pg_temp.k(), pg_temp.tn('last'), 'on') ->> 'ok', 'true', 'is always answered too');
select is(pg_temp.agreed('rahul'), true, 'turns it back on');
select is(pg_temp.msg('919800000902', 'START') ->> 'result', 'unknown', 'but not for one who never agreed');
select is(pg_temp.agreed('bina'), false, 'who still gets nothing');
select pg_temp.complain('c2', 'fixed');
set local role anon;
select public.tenant_set_whatsapp(current_setting('t.link'), false, '2026-12-26');
select pg_temp.as_admin();
select is(pg_temp.claim(), 0, 'the switch stops it just before it goes');
select pg_temp.sw('assistant', false), pg_temp.sw('messages', false);
select pg_temp.msg('919800000901', 'START');
select pg_temp.msg('919800000901', 'STOP');
select is(pg_temp.agreed('rahul'), false, 'STOP counts even while the PG is off');
select pg_temp.sw('assistant', true), pg_temp.sw('messages', true);

-- ---------- owners and wardens stop ----------
select pg_temp.finish_all();
select pg_temp.pay('o1');
select pg_temp.as_user('f1');
select public.set_my_wa_alerts(false);
select is(public.my_wa_links(pg_temp.tn('p1')) -> 'mine' ->> 'alerts_on', 'false', 'the switch on their page');
select pg_temp.as_admin();
select is(pg_temp.claim(), 0, 'nothing goes');
select is(pg_temp.st('o1'), 'queued', 'theirs waits');
select pg_temp.as_user('f1');
select public.set_my_wa_alerts(true);
select pg_temp.as_user('f3');
select throws_ok($$ select public.set_my_wa_alerts(true) $$, 'P0002', null, 'nothing to switch without a connected phone');
select pg_temp.as_admin();
select pg_temp.due('o1');
select is(pg_temp.claim(), 1, 'and goes once they start again');
select pg_temp.msg('919700000901', 'stop');
select is((select alerts_on from public.wa_identities where wa_id = '919700000901'), false, 'STOP counts when it arrives');
select pg_temp.msg('919700000901', 'start');
select pg_temp.finish_all();

-- ---------- failures, then one email ----------
update public.wa_messages set created_at = now() - interval '25 hours' where direction = 'in' and (wa_id like '9197000009%' or wa_id like '9198000009%');
update public.wa_settings set email_on = true;
select pg_temp.pay('e1');
select is(pg_temp.fails('e1'), 'queued', 'first try fails');
select is(pg_temp.mins('e1'), 1::numeric, 'again after 1 minute');
select is((pg_temp.m('e1')).place_at, null, 'Meta refused it, so it took no place');
select pg_temp.fails('e1');
select is(pg_temp.mins('e1'), 5::numeric, 'then 5');
select pg_temp.fails('e1');
select is(pg_temp.mins('e1'), 30::numeric, 'then 30');
select is(pg_temp.emails(), '[]'::jsonb, 'no email yet');
select is(pg_temp.fails('e1'), 'email', 'after the fourth: email');
select is(pg_temp.claim(), 0, 'and no WhatsApp message');
select pg_temp.put('mail', pg_temp.emails()::text);
select is(current_setting('t.mail')::jsonb -> 0 ->> 'to', 'owner@c.test', 'to their sign-in address');
select is((current_setting('t.mail')::jsonb -> 0) - array['id', 'code', 'to'], '{"pg": "Bandra"}'::jsonb, 'with the PG and nothing else');
select is(pg_temp.emails(), '[]'::jsonb, 'handed out once');
select public.wa_email_result(pg_temp.k(), (pg_temp.m('e1')).id, '');
select is(pg_temp.st('e1'), 'emailed', 'sent');
select pg_temp.due('e1');
select is(pg_temp.claim() + jsonb_array_length(pg_temp.emails()), 0, 'and nothing more, on either');
select public.wa_find_missing_alerts();
select is((select count(*)::int from public.wa_messages where about_id = pg_temp.tn('e1')), 1, 'the check does not send it again');
select pg_temp.as_user('f1');
select is((select jsonb_agg(a ->> 'reason') from jsonb_array_elements(public.my_undelivered_alerts(pg_temp.tn('p1'))) a where a ->> 'about_id' = (select invoice_id::text from public.bill_events where id = pg_temp.tn('e1'))),
  '["emailed"]'::jsonb, 'the home page says it was emailed');
select pg_temp.as_admin();
set local role anon;
select is(public.wa_open_view(current_setting('t.mail')::jsonb -> 0 ->> 'code') ->> 'state', 'sign_in', 'the link asks an owner to sign in');
select throws_ok($$ select public.wa_claim_emails('nope', 5) $$, '42501', 'Not allowed', 'emails need the key');
select throws_ok($$ select public.wa_email_result('nope', null, '') $$, '42501', 'Not allowed', 'so does their result');
select throws_ok($$ select public.wa_claim_emails_if(true, 5) $$, '42501', null, 'nobody skips the hours');
select pg_temp.as_admin();
select is(public.wa_claim_emails_if(false, 5), '[]'::jsonb, 'no emails at night');

select pg_temp.pay('e2');
select pg_temp.claim();
select is(pg_temp.res('e2', 'stuck', '131026'), 'email', 'a number that can''t get WhatsApp: email at once');
select pg_temp.emails();
select public.wa_email_result(pg_temp.k(), (pg_temp.m('e2')).id, 'email_failed');
select is(pg_temp.st('e2') || pg_temp.mins('e2'), 'queued60', 'the email failed: WhatsApp every hour');
select is(pg_temp.fails('e2'), 'queued', 'still failing');
update public.wa_messages set attempts = 9 where about_id = pg_temp.tn('e2');
select is(pg_temp.fails('e2') || pg_temp.mins('e2'), 'queued60', 'every hour, never a second email');
select pg_temp.pay('e3');
select pg_temp.claim();
select pg_temp.res('e3', 'stuck', 'x');
select pg_temp.emails();
select pg_temp.due('e3');
select pg_temp.emails();
select is((pg_temp.m('e3')).error, 'email_unsure', 'we stopped while emailing: not emailed again');
select pg_temp.pay('e4');
select pg_temp.claim();
select pg_temp.res('e4', 'sent');
select public.wa_status(pg_temp.k(), 'w4', (pg_temp.m('e4')).id::text, 'failed', '131026', false);
select is(pg_temp.st('e4'), 'email', 'refused later by Meta: the same');
select public.wa_status(pg_temp.k(), 'w4', (pg_temp.m('e4')).id::text, 'delivered', '', false);
select is(jsonb_array_length(pg_temp.emails()), 0, 'it arrived after all: no email');
select pg_temp.pay('e5');
select pg_temp.claim();
select pg_temp.res('e5', 'stuck', 'x');
select pg_temp.msg('919700000901', 'STOP');
select is(jsonb_array_length(pg_temp.emails()), 0, 'STOP covers the email');
select pg_temp.msg('919700000901', 'START');

-- ---------- no email possible ----------
select pg_temp.finish_all();
update auth.users set email_confirmed_at = null where id = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.pay('n1');
select pg_temp.fails('n1'), pg_temp.fails('n1'), pg_temp.fails('n1');
select is(pg_temp.fails('n1') || pg_temp.mins('n1'), 'queued60', 'no confirmed address: WhatsApp every hour');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-0000000000f1';
select is(pg_temp.fails('n1'), 'email', 'an address since then: email');
update public.wa_settings set email_on = false;
select is(jsonb_array_length(pg_temp.emails()), 0, 'the mailbox was taken away');
select is(pg_temp.st('n1'), 'queued', 'back to WhatsApp');
select is(pg_temp.fails('n1') || pg_temp.mins('n1'), 'queued60', 'every hour');
set local role anon;
select public.wa_claim_alerts(pg_temp.k(), 1, true);
select pg_temp.as_admin();
select is((select email_on from public.wa_settings), true, 'the web app says it has a mailbox');

-- ---------- emails a day ----------
select pg_temp.finish_all();
update public.wa_settings set emails_a_day = 1;
select pg_temp.pay('d1'), pg_temp.pay('d2');
select pg_temp.claim();
select pg_temp.res('d1', 'stuck', 'x'), pg_temp.res('d2', 'stuck', 'x');
select is(jsonb_array_length(pg_temp.emails()), 1, 'one email a day allowed: one goes');
select is(pg_temp.emails(), '[]'::jsonb, 'the other waits');
select is((pg_temp.m('d2')).next_try_at, (public.today_ist() + 1 + time '09:00') at time zone 'Asia/Kolkata', 'for the next morning');
select is(pg_temp.st('d2'), 'email', 'and is still an email');
update public.wa_settings set emails_a_day = 300;

-- ---------- Meta's daily limit: 250 people, 220 used ----------
select pg_temp.finish_all();
update public.wa_messages set created_at = now() - interval '25 hours' where direction = 'in' and (wa_id like '9197000009%' or wa_id like '9198000009%');
insert into public.wa_messages (direction, wa_id, kind, send_status, place_at)
  select 'out', '9190000' || lpad(n::text, 5, '0'), 'reply', 'sent', now() from generate_series(1, 220) n;
create or replace function public.wa_rent_day(p_tenancy_id uuid) returns integer language sql immutable as 'select 0';
insert into public.wa_residents (tenant_id, org_id, notice_version) select x.id, x.org_id, '2026-12-26' from public.tenants x
  where x.org_id = pg_temp.tn('org') and x.phone <> '+919800000901';
select public.wa_resident_choice((select tenant_id from public.tenancies where id = pg_temp.tn('rahul')), true, '2026-12-26', now());
create function pg_temp.bill(n text, p_who text, p_due integer) returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.invoices (org_id, property_id, tenancy_id, kind, period_from, period_to, due_date, created_by)
  values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn(p_who), 'rent', '2020-01-01'::date + p_due * 40, '2020-01-01'::date + p_due * 40 + 30,
    public.today_ist() + p_due, '00000000-0000-0000-0000-0000000000f1') returning id into v;
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
  values (pg_temp.tn('org'), v, pg_temp.tn(p_who), 'rent', 'Rent', 9000000, '00000000-0000-0000-0000-0000000000f1');
  perform pg_temp.put(n, v::text);
end $$;
select pg_temp.bill('b3', 'rahul', 3), pg_temp.bill('b1', 'neha', 1), pg_temp.bill('b2', 'bina', 1);
select pg_temp.pay('p1x');
select pg_temp.put('payx', current_setting('t.p1x'));
insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
  values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn('bina'), 'wifi', 'Down', 'tenant') returning pg_temp.put('cx', id::text);
select public.wa_alert_for('rent_due', pg_temp.tn(n)) from unnest(array['b1', 'b2', 'b3']) n;
select is(pg_temp.claim(), 1, 'one message goes');
select is(pg_temp.st('payx'), 'reserved', 'the approval');
select is(pg_temp.st('b3'), 'queued', 'rent due in 3 days');
select is((pg_temp.m('b3')).next_try_at, (public.today_ist() + 1 + time '09:00') at time zone 'Asia/Kolkata', 'waits for the next morning');
select is((pg_temp.m('b3')).attempts::int, 0, 'which is not a failed try');
select is(pg_temp.st('b1'), 'email', 'rent due tomorrow: email');
select is(pg_temp.st('b2') || pg_temp.mins('b2'), 'queued15', 'no address: the next free place');
select is(pg_temp.st('cx'), 'email', 'a warden''s update: email at once');
select is((select count(distinct wa_id)::int from public.wa_messages where place_at > now() - interval '24 hours'), 221, 'one more place used');
select pg_temp.res('payx', 'sent');
select pg_temp.pay('again');
update public.wa_settings set people_limit = 221;
select is(pg_temp.claim(), 1, 'someone messaged today takes no new place');
select pg_temp.res('again', 'sent');
select is((select count(distinct wa_id)::int from public.wa_messages where place_at > now() - interval '24 hours'), 221, 'still 221');
select pg_temp.msg('919800000902', 'hi');
select pg_temp.due('b2');
select is(pg_temp.claim(), 1, 'nor does someone who wrote to us');
select is((pg_temp.m('b2')).place_at, null, 'they are not counted');
select pg_temp.finish_all();
update public.wa_messages set place_at = now() - interval '23 hours' where place_at is not null and wa_id like '9190000%';
select pg_temp.pay('full');
select is(pg_temp.claim(), 1, 'the last place, for an approval');
update public.wa_messages set place_at = now() where wa_id like '9190000%' and place_at is not null;
select pg_temp.finish_all();
update public.wa_settings set people_limit = 220;
select pg_temp.pay('over');
select is(pg_temp.claim(), 0, 'no place at all');
select is(pg_temp.st('over'), 'email', 'even an approval goes by email');
update public.wa_messages set place_at = now() - interval '25 hours' where place_at is not null;
select pg_temp.finish_all();
select pg_temp.pay('next');
select is(pg_temp.claim(), 1, 'a day later the places are free');

select * from finish();
rollback;
