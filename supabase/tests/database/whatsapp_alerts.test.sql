-- WhatsApp paid alerts. Spec: docs/specs/2026-12-26-whatsapp-paid-alerts/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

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
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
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
select is(pg_temp.alerts('cash_approval'), 0::bigint, 'no linked number, no alert');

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
select is(pg_temp.alerts('cash_approval'), 2::bigint, 'one for the payment, one for the handover');
create function pg_temp.par(p_handover boolean) returns jsonb language sql as $$
  select params from public.wa_messages where template = 'cash_approval' and org_id = current_setting('t.org')::uuid and (params ? 'handover') = p_handover $$;
select is(pg_temp.par(false) ->> 'name', 'Asha Rao', 'who paid');
select is((pg_temp.par(false) ->> 'amount')::bigint, 250000::bigint, 'amount in paise');
select is(pg_temp.par(true) - 'pg' - 'by',
  '{"count": 2, "amount": 800000, "method": "cash", "handover": true}'::jsonb, 'one handover alert with the count and total');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.record_payment(current_setting('t.t2')::uuid, 100000, 'cash', '', public.today_ist(), '');
select public.staff_raise_complaint(current_setting('t.t1')::uuid, 'plumbing', 'Tap leaks');
select pg_temp.as_admin();
select is(pg_temp.alerts('cash_approval'), 2::bigint, 'the owner is not alerted about their own entry');
select is((select a.role::text from public.wa_messages m join public.wa_identities i on i.id = m.identity_id join public.wa_pg_access a on a.user_id = i.user_id and a.property_id = m.property_id
  where m.template = 'complaint_new' and m.org_id = current_setting('t.org')::uuid), 'warden', 'complaints go to the warden');
select is((select params ->> 'note' from public.wa_messages where template = 'complaint_new' and org_id = current_setting('t.org')::uuid),
  'Tap leaks', 'in the complaint''s own words');

update public.tenancies set notice_request_on = public.today_ist() + 30, notice_requested_at = now() where id = current_setting('t.t1')::uuid;
update public.tenancies set updated_at = now() where id = current_setting('t.t1')::uuid;
select is((select count(*) from public.wa_messages where kind = 'alert' and org_id = current_setting('t.org')::uuid), 3::bigint, 'a notice sends nothing: it isn''t one of the nine');
select is((select count(*) from public.wa_messages m join public.wa_identities i on i.id = m.identity_id join public.wa_pg_access a on a.user_id = i.user_id and a.property_id = m.property_id
  where m.kind = 'alert' and a.role = 'warden' and m.org_id = current_setting('t.org')::uuid and m.params ? 'amount'), 0::bigint,
  'no amounts to wardens');

update public.wa_identities set alerts_on = false where wa_id = '919700000402';
insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
  values (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, current_setting('t.t2')::uuid, 'wifi', 'Down', 'tenant');
select is((select count(*) from public.wa_messages m join public.wa_identities i on i.id = m.identity_id join public.wa_pg_access a on a.user_id = i.user_id and a.property_id = m.property_id
  where m.template = 'complaint_new' and a.role = 'owner' and m.org_id = current_setting('t.org')::uuid), 1::bigint,
  'warden off WhatsApp: the owner gets the complaint');
update public.wa_identities set alerts_on = true where wa_id = '919700000402';

-- ---------- STOP and keys ----------
set local role anon;
select throws_ok($$ select public.wa_set_alerts('nope', '1', false) $$, '42501', 'Not allowed', 'STOP needs the key');
select is(public.wa_set_alerts(pg_temp.k(), '919700000401', false), true, 'STOP');
select is(public.wa_set_alerts(pg_temp.k(), '919799999999', false), false, 'STOP from an unknown number does nothing');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select is((public.my_wa_links(current_setting('t.p1')::uuid) -> 'mine' ->> 'alerts_on'), 'false', 'the page shows alerts are off');

select * from finish();
rollback;
