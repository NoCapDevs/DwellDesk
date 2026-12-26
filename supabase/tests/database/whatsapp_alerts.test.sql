-- WhatsApp paid alerts. Spec: docs/specs/2026-12-26-whatsapp-paid-alerts/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(38);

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
create function pg_temp.bed(p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = '101' and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;
-- This PG's alerts only: the claim function is global and local data may hold others.
create function pg_temp.alerts(p_template text) returns bigint language sql as $$
  select count(*) from public.wa_messages where kind = 'alert' and template = p_template
    and org_id = current_setting('t.org')::uuid;
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.org', public.create_organization('Alert PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Bandra', 'Mumbai', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
select set_config('t.t1', public.add_tenant(pg_temp.bed('A'), 'Asha Rao', '+919800000401', null, '2026-11-01', 900000)::text, true);
select set_config('t.t2', public.add_tenant(pg_temp.bed('B'), 'Bina Shah', '+919800000402', null, '2026-11-01', 800000)::text, true);

select pg_temp.as_admin();
insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  values (current_setting('t.p1')::uuid, current_setting('t.org')::uuid, true)
  on conflict (property_id) do update set whatsapp_assistant = true;
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000f2', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000f2';

-- Nobody linked yet: nothing queued, nothing breaks.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select lives_ok(format($$ select public.record_payment(%L, 100000, 'cash', '', public.today_ist(), '') $$, current_setting('t.t1')),
  'recording cash works with no number linked');
select pg_temp.as_admin();
select is(pg_temp.alerts('dd_payment_waiting'), 0::bigint, 'no linked number, no alert');

insert into public.wa_identities (user_id, wa_id, linked_at, consent_at) values
  ('00000000-0000-0000-0000-0000000000f1', '919700000401', now(), now()),
  ('00000000-0000-0000-0000-0000000000f2', '919700000402', now(), now());
insert into public.wa_pg_access (org_id, property_id, role, user_id) values
  (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 'warden', '00000000-0000-0000-0000-0000000000f2');

-- ---------- what queues what ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select public.record_payment(current_setting('t.t1')::uuid, 250000, 'cash', '', public.today_ist(), '');
select set_config('t.h', public.record_cash_handover(current_setting('t.p1')::uuid, public.today_ist(), jsonb_build_array(
  jsonb_build_object('tenancy_id', current_setting('t.t1'), 'amount', 500000),
  jsonb_build_object('tenancy_id', current_setting('t.t2'), 'amount', 300000)), '')::text, true);
select pg_temp.as_admin();
set constraints all immediate;
select is(pg_temp.alerts('dd_payment_waiting'), 1::bigint, 'one payment alert; handover rows do not add more');
select is((select params ->> 'name' from public.wa_messages where template = 'dd_payment_waiting' and org_id = current_setting('t.org')::uuid), 'Asha Rao', 'who paid');
select is((select (params ->> 'amount')::bigint from public.wa_messages where template = 'dd_payment_waiting' and org_id = current_setting('t.org')::uuid), 250000::bigint, 'amount in paise');
select is((select params - 'pg' from public.wa_messages where template = 'dd_cash_handover' and org_id = current_setting('t.org')::uuid),
  '{"count": 2, "amount": 800000}'::jsonb, 'one handover alert with the count and total');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.record_payment(current_setting('t.t2')::uuid, 100000, 'cash', '', public.today_ist(), '');
select public.staff_raise_complaint(current_setting('t.t1')::uuid, 'plumbing', 'Tap leaks');
select pg_temp.as_admin();
select is(pg_temp.alerts('dd_payment_waiting'), 1::bigint, 'the owner is not alerted about their own entry');
select is((select a.role::text from public.wa_messages m join public.wa_identities i on i.id = m.identity_id join public.wa_pg_access a on a.user_id = i.user_id and a.property_id = m.property_id
  where m.template = 'dd_complaint_new' and m.org_id = current_setting('t.org')::uuid), 'warden', 'complaints go to the warden');
select is((select params::text like '%Tap leaks%' from public.wa_messages where template = 'dd_complaint_new' and org_id = current_setting('t.org')::uuid),
  false, 'the complaint text is not sent');

update public.tenancies set notice_request_on = public.today_ist() + 30, notice_requested_at = now() where id = current_setting('t.t1')::uuid;
update public.tenancies set updated_at = now() where id = current_setting('t.t1')::uuid;
select is(pg_temp.alerts('dd_notice_waiting'), 1::bigint, 'one notice alert');
select is((select count(*) from public.wa_messages m join public.wa_identities i on i.id = m.identity_id join public.wa_pg_access a on a.user_id = i.user_id and a.property_id = m.property_id
  where m.kind = 'alert' and a.role = 'warden' and m.org_id = current_setting('t.org')::uuid and m.params ? 'amount'), 0::bigint,
  'no amounts to wardens');

update public.wa_identities set alerts_on = false where wa_id = '919700000402';
insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
  values (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, current_setting('t.t2')::uuid, 'wifi', 'Down', 'tenant');
select is((select count(*) from public.wa_messages m join public.wa_identities i on i.id = m.identity_id join public.wa_pg_access a on a.user_id = i.user_id and a.property_id = m.property_id
  where m.template = 'dd_complaint_new' and a.role = 'owner' and m.org_id = current_setting('t.org')::uuid), 1::bigint,
  'warden off WhatsApp: the owner gets the complaint');
update public.wa_identities set alerts_on = true where wa_id = '919700000402';

-- ---------- claim and send ----------
update public.wa_messages set next_try_at = now() + interval '1 day' where kind = 'alert' and org_id <> current_setting('t.org')::uuid;
set local role anon;
select throws_ok($$ select public.wa_claim_alerts('nope', 5) $$, '42501', 'Not allowed', 'claim needs the key');
select throws_ok($$ select public.wa_status('nope', 'x', 'read', '') $$, '42501', 'Not allowed', 'status needs the key');
select throws_ok($$ select public.wa_set_alerts('nope', '1', false) $$, '42501', 'Not allowed', 'STOP needs the key');
select throws_ok($$ select public.wa_queue_alert(null, null, 'owner', 'x', 'e', '{}') $$, '42501', null, 'nobody queues directly');
select set_config('t.c', public.wa_claim_alerts(pg_temp.k(), 50)::text, true);
select is(jsonb_array_length(current_setting('t.c')::jsonb), 5, 'every waiting alert is claimed');
select is(public.wa_claim_alerts(pg_temp.k(), 50), '[]'::jsonb, 'and only once');
select is(current_setting('t.c')::jsonb -> 0 ->> 'to', '919700000401', 'with the number to send to');
select is(public.wa_alert_result(pg_temp.k(), (current_setting('t.c')::jsonb -> 0 ->> 'id')::uuid, 'wamid.a1', true, '', false), 'sent', 'sent');
select throws_ok(format($$ select public.wa_alert_result(%L, %L, 'x', true, '', false) $$, pg_temp.k(), current_setting('t.c')::jsonb -> 0 ->> 'id'),
  'P0002', 'Alert not found', 'recorded once');
select is(public.wa_alert_result(pg_temp.k(), (current_setting('t.c')::jsonb -> 1 ->> 'id')::uuid, '', false, '131049', false), 'failed', 'a permanent failure ends it');
select is(public.wa_alert_result(pg_temp.k(), (current_setting('t.c')::jsonb -> 2 ->> 'id')::uuid, '', false, '500', true), 'queued', 'a temporary one is tried again');
select is(public.wa_claim_alerts(pg_temp.k(), 50), '[]'::jsonb, 'but not at once');
select pg_temp.as_admin();
update public.wa_messages set next_try_at = now() where kind = 'alert' and send_status = 'queued' and org_id = current_setting('t.org')::uuid;
set local role anon;
select is(jsonb_array_length(public.wa_claim_alerts(pg_temp.k(), 50)), 1, 'second try');
select is(public.wa_alert_result(pg_temp.k(), (current_setting('t.c')::jsonb -> 2 ->> 'id')::uuid, '', false, '500', true), 'queued', 'still trying');
select pg_temp.as_admin();
update public.wa_messages set next_try_at = now() where kind = 'alert' and send_status = 'queued' and org_id = current_setting('t.org')::uuid;
set local role anon;
select is(jsonb_array_length(public.wa_claim_alerts(pg_temp.k(), 50)), 1, 'third try');
select is(public.wa_alert_result(pg_temp.k(), (current_setting('t.c')::jsonb -> 2 ->> 'id')::uuid, '', false, '500', true), 'queued', 'and again');
select pg_temp.as_admin();
update public.wa_messages set next_try_at = now() where kind = 'alert' and send_status = 'queued' and org_id = current_setting('t.org')::uuid;
set local role anon;
select is(jsonb_array_length(public.wa_claim_alerts(pg_temp.k(), 50)), 1, 'fourth try');
select is(public.wa_alert_result(pg_temp.k(), (current_setting('t.c')::jsonb -> 2 ->> 'id')::uuid, '', false, '500', true), 'failed', 'four tries at most');

-- ---------- delivery ----------
select is(public.wa_status(pg_temp.k(), 'wamid.a1', 'read', ''), true, 'read');
select is(public.wa_status(pg_temp.k(), 'wamid.a1', 'delivered', ''), false, 'a late "delivered" does not undo "read"');
select is(public.wa_status(pg_temp.k(), 'wamid.unknown', 'delivered', ''), false, 'someone else''s message is ignored');

-- ---------- access, STOP, unlink ----------
select is(public.wa_set_alerts(pg_temp.k(), '919700000401', false), true, 'STOP');
select is(public.wa_set_alerts(pg_temp.k(), '919799999999', false), false, 'STOP from an unknown number does nothing');
select pg_temp.as_admin();
insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
  values (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, current_setting('t.t2')::uuid, 'food', 'Cold', 'tenant');
update public.memberships set status = 'revoked' where user_id = '00000000-0000-0000-0000-0000000000f2';
set local role anon;
select is(public.wa_claim_alerts(pg_temp.k(), 50), '[]'::jsonb, 'a removed warden gets nothing, even if already queued');
select pg_temp.as_admin();
select is((select error from public.wa_messages where template = 'dd_complaint_new' and org_id = current_setting('t.org')::uuid
  and params ->> 'category' = 'food'), 'no_access', 'and it says why');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select is((public.my_wa_links(current_setting('t.p1')::uuid) -> 'mine' ->> 'alerts_on'), 'false', 'the page shows alerts are off');

select * from finish();
rollback;
