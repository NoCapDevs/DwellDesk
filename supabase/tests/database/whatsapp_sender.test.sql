-- WhatsApp task 3: no alert is missed. Spec: docs/specs/2026-12-26-wa-task-3-sender/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Local leftovers would be claimed too.
update public.wa_messages set send_status = 'failed' where kind = 'alert';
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

insert into public.wa_identities (user_id, wa_id, linked_at, consent_at) values
  ('00000000-0000-0000-0000-0000000000f1', '919700000401', now(), now()),
  ('00000000-0000-0000-0000-0000000000f2', '919700000402', now(), now());
insert into public.wa_pg_access (org_id, property_id, role, user_id) values
  (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 'warden', '00000000-0000-0000-0000-0000000000f2');


create function pg_temp.o() returns uuid language sql as $$ select current_setting('t.org')::uuid $$;
create function pg_temp.pg() returns uuid language sql as $$ select current_setting('t.p1')::uuid $$;
create function pg_temp.tn(n text) returns uuid language sql as $$ select current_setting('t.' || n)::uuid $$;
-- A payment waiting for the owner, recorded by the warden.
create function pg_temp.pay(p_ref text) returns uuid language sql security definer as $$
  with i as (insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
      values (pg_temp.o(), pg_temp.pg(), pg_temp.tn('t1'), 'one_off', public.today_ist() + 30, '00000000-0000-0000-0000-0000000000f2') returning id),
    l as (insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
      select pg_temp.o(), id, pg_temp.tn('t1'), 'one_off', 'Rent', 100000, '00000000-0000-0000-0000-0000000000f2' from i),
    r as (insert into public.rent_requests (org_id, property_id, tenancy_id, invoice_id, sent_at, cash_amount, cash_by, cash_at)
      select pg_temp.o(), pg_temp.pg(), pg_temp.tn('t1'), id, now(), 100000, '00000000-0000-0000-0000-0000000000f2', now() from i returning id, invoice_id),
    p as (insert into public.bill_events (org_id, property_id, tenancy_id, invoice_id, request_id, kind, role, by_user, amount)
      select pg_temp.o(), pg_temp.pg(), pg_temp.tn('t1'), invoice_id, id, 'to_owner', 'warden', '00000000-0000-0000-0000-0000000000f2', 100000 from r returning id)
  select id from p;
$$;
create function pg_temp.claim() returns jsonb language sql security definer as $$ select public.wa_claim_alerts_if(true, 50) $$;
create function pg_temp.a(p_about uuid) returns public.wa_messages language sql security definer as $$
  select * from public.wa_messages where about_id = p_about and kind = 'alert' order by seq desc limit 1;
$$;
create function pg_temp.res(p_about uuid, p_result text, p_wid text, p_err text) returns text language sql as $$
  select public.wa_alert_result(pg_temp.k(), (pg_temp.a(p_about)).id, (pg_temp.a(p_about)).attempts::int, p_result, p_wid, p_err);
$$;
create function pg_temp.due(p_about uuid) returns void language sql security definer as $$
  update public.wa_messages set next_try_at = now() where about_id = p_about;
$$;
create function pg_temp.mins(p_about uuid) returns numeric language sql as $$
  select round(extract(epoch from (pg_temp.a(p_about)).next_try_at - now()) / 60);
$$;
create function pg_temp.shown(p_user uuid) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.as_user(p_user);
  v := public.my_undelivered_alerts(pg_temp.pg());
  perform pg_temp.as_admin();
  return v;
end;
$$;

-- ---------- two workers at once ----------
-- First: a claim keeps the lock until this test ends.
select dblink_connect('other', format('host=%s port=5432 dbname=postgres user=postgres password=postgres', host(inet_server_addr())));
select dblink_exec('other', 'begin');
select x from dblink('other', $$ select pg_advisory_xact_lock(hashtext('wa_claim_alerts'))::text $$) t(x text);
select is(public.wa_claim_alerts_if(true, 10), null, 'a second worker is told to come back, and holds nothing up');
select is(public.wa_claim_emails_if(true, 5), null, 'the same for emails');
select dblink_exec('other', 'rollback');
select dblink_disconnect('other');
select is(public.wa_claim_alerts_if(true, 10), '[]'::jsonb, 'a moment later it can');

-- ---------- hours ----------
select is(public.wa_open_hours(t::timestamptz), e, t) from (values
  ('2026-12-27 08:59:59+05:30', false), ('2026-12-27 09:00:00+05:30', true),
  ('2026-12-27 19:59:59+05:30', true), ('2026-12-27 20:00:00+05:30', false)) x(t, e);
select set_config('t.x', pg_temp.pay('x')::text, true);
select is(public.wa_claim_alerts_if(false, 50), '[]'::jsonb, 'held at night');
select is(public.wa_tick_if(false), 'idle', 'and the app is not woken for it');
select isnt(public.wa_tick_if(true), 'idle', 'in the morning it is');
select public.wa_receive(pg_temp.k(), '[{"id":"n1","from":"919700000401","kind":"text","body":"hi"}]');
select isnt(public.wa_tick_if(false), 'idle', 'a person who writes at night is answered at night');
update public.wa_messages set work_status = 'done' where wa_message_id = 'n1';

-- ---------- order ----------
select public.staff_raise_complaint(pg_temp.tn('t1'), 'wifi', 'Down') from (select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1')) z;
select pg_temp.as_admin();
update public.wa_messages set created_at = now() - interval '1 hour' where template = 'complaint_new' and org_id = pg_temp.o();
select is((select jsonb_agg(c ->> 'template') from jsonb_array_elements(pg_temp.claim()) c),
  '["payment_to_check", "complaint_new"]'::jsonb, 'approvals first, even before an older update');
select is(pg_temp.claim(), '[]'::jsonb, 'handed out once');

-- ---------- keys ----------
set local role anon;
select throws_ok($$ select public.wa_claim_alerts('nope', 5) $$, '42501', 'Not allowed', 'claim needs the key');
select throws_ok($$ select public.wa_alert_result('nope', null, 1, 'sent', '', '') $$, '42501', 'Not allowed', 'a result needs the key');
select throws_ok($$ select public.wa_status('nope', 'x', '', 'read', '', false) $$, '42501', 'Not allowed', 'a status needs the key');
select throws_ok($$ select public.wa_alert_for('x', null) $$, '42501', null, 'nobody queues directly');
select throws_ok($$ select public.my_undelivered_alerts(pg_temp.pg()) $$, '42501', null, 'the home page list needs sign-in');

-- ---------- retries never end while it waits ----------
select is(pg_temp.res(pg_temp.tn('x'), 'retry', '', '503'), 'queued', 'a temporary failure is tried again');
select is(pg_temp.mins(pg_temp.tn('x')), 1::numeric, 'after 1 minute');
select pg_temp.as_admin();
update public.wa_messages set attempts = 9, created_at = now() - interval '3 days', next_try_at = now() where about_id = pg_temp.tn('x');
select is(jsonb_array_length(pg_temp.claim()), 1, 'still tried after nine tries and three days');
select is(pg_temp.res(pg_temp.tn('x'), 'retry', '', '503'), 'queued', 'and again');
select is(pg_temp.mins(pg_temp.tn('x')), 60::numeric, 'every hour');
select pg_temp.due(pg_temp.tn('x'));
select pg_temp.claim();
select is(public.wa_alert_result(pg_temp.k(), (pg_temp.a(pg_temp.tn('x'))).id, 1, 'sent', 'w', ''), null, 'a sender that lost its claim cannot report');
select is(pg_temp.res(pg_temp.tn('x'), 'unclear', '', 'unsure'), 'unclear', 'no answer from Meta');
update public.wa_messages set attempts = 1 where about_id = pg_temp.tn('x');
select pg_temp.due(pg_temp.tn('x'));
select pg_temp.claim();
select pg_temp.res(pg_temp.tn('x'), 'unclear', '', 'unsure');
select is(pg_temp.mins(pg_temp.tn('x')), 10::numeric, 'is sent again after 10 minutes');
select is(public.wa_status(pg_temp.k(), 'wamid.x', (pg_temp.a(pg_temp.tn('x'))).id::text, 'delivered', '', false), true, 'unless Meta says it arrived, by our own id');
select pg_temp.due(pg_temp.tn('x'));
select is(pg_temp.claim(), '[]'::jsonb, 'then it is finished');
select is(public.wa_status(pg_temp.k(), 'wamid.x', '', 'read', '', false), true, 'read');
select is(public.wa_status(pg_temp.k(), 'wamid.x', '', 'delivered', '', false), false, 'never moves backwards');
select is(public.wa_status(pg_temp.k(), 'wamid.nobody', 'junk', 'read', '', false), false, 'someone else''s message is ignored');

-- ---------- accepted, then failed ----------
select set_config('t.y', pg_temp.pay('y')::text, true);
select pg_temp.claim();
select is(pg_temp.res(pg_temp.tn('y'), 'sent', 'wamid.y', ''), 'sent', 'Meta took it');
select is(pg_temp.shown('00000000-0000-0000-0000-0000000000f1'), '[]'::jsonb, 'not on the web yet');
update public.wa_messages set first_try_at = now() - interval '61 minutes' where about_id = pg_temp.tn('y');
select is(pg_temp.shown('00000000-0000-0000-0000-0000000000f1') -> 0 ->> 'reason', 'phone', 'not delivered after an hour: on the web');
select public.wa_status(pg_temp.k(), 'wamid.y', '', 'failed', '131000', true);
select is((pg_temp.a(pg_temp.tn('y'))).send_status, 'queued', 'a reported failure is tried again');
select pg_temp.due(pg_temp.tn('y'));
select pg_temp.claim();
select pg_temp.res(pg_temp.tn('y'), 'stuck', '', '131026');
select is(pg_temp.mins(pg_temp.tn('y')), 60::numeric, 'what cannot work now is tried hourly');
update public.wa_messages set first_try_at = now() where about_id = pg_temp.tn('y');
select is(pg_temp.shown('00000000-0000-0000-0000-0000000000f1') -> 0 ->> 'reason', 'number', 'and shows on the web at once');
select is(pg_temp.shown('00000000-0000-0000-0000-0000000000f1')::text like '%100000%', false, 'without the amount');
select is(pg_temp.shown('00000000-0000-0000-0000-0000000000f2'), '[]'::jsonb, 'a warden does not see the owner''s');

-- ---------- dealt with ----------
update public.rent_requests set status = 'approved', decided_at = now(), decided_by = '00000000-0000-0000-0000-0000000000f1' where id = (select request_id from public.bill_events where id = pg_temp.tn('y'));
select is(pg_temp.shown('00000000-0000-0000-0000-0000000000f1'), '[]'::jsonb, 'dealt with: gone from the web');
select pg_temp.due(pg_temp.tn('y'));
select is(pg_temp.claim(), '[]'::jsonb, 'and not sent');
select is((pg_temp.a(pg_temp.tn('y'))).send_status, 'skipped', 'recorded as skipped');
select is(public.wa_event('new_tenant', gen_random_uuid()), null, 'a rent decision that is gone is not waiting');
select set_config('t.c', (select id from public.complaints where org_id = pg_temp.o() limit 1)::text, true);
select pg_temp.due(pg_temp.tn('c'));
update public.complaints set status = 'in_progress' where id = pg_temp.tn('c');
select pg_temp.claim();
select is((pg_temp.a(pg_temp.tn('c'))).send_status, 'skipped', 'a complaint being fixed needs no alert');
update public.complaints set status = 'open' where id = pg_temp.tn('c');
select is((pg_temp.a(pg_temp.tn('c'))).send_status, 'queued', 'back to open: waits again at once');
select is(public.wa_find_missing_alerts(), 0, 'and is not queued twice');

-- ---------- the alert was never created ----------
alter table public.bill_events disable trigger bill_events_wa_alert;
select set_config('t.z', pg_temp.pay('z')::text, true);
select is((pg_temp.a(pg_temp.tn('z'))).id, null, 'a payment without an alert');
select is(public.wa_find_missing_alerts(), 1, 'the check finds it');
select is((pg_temp.a(pg_temp.tn('z'))).send_status, 'queued', 'and queues them');
select is((pg_temp.a(pg_temp.tn('z'))).params ->> 'amount', '100000', 'with the right total');
select is(public.wa_find_missing_alerts(), 0, 'once');
select set_config('t.old', pg_temp.pay('old')::text, true);
update public.bill_events set created_at = now() - interval '2 days' where id = pg_temp.tn('old');
select is(public.wa_find_missing_alerts(), 0, 'nothing from before the phone was connected');

-- ---------- STOP and a new phone hold, not drop ----------
select public.wa_set_alerts(pg_temp.k(), '919700000401', false);
select pg_temp.claim();
select is((pg_temp.a(pg_temp.tn('z'))).send_status, 'queued', 'STOP holds it');
select is(pg_temp.shown('00000000-0000-0000-0000-0000000000f1'), '[]'::jsonb, 'and is not shown as a failure');
select public.wa_set_alerts(pg_temp.k(), '919700000401', true);
update public.wa_identities set wa_id = '919700000499' where wa_id = '919700000401';
select pg_temp.due(pg_temp.tn('z'));
select is((select c ->> 'to' from jsonb_array_elements(pg_temp.claim()) c where c ->> 'id' = (pg_temp.a(pg_temp.tn('z'))).id::text),
  '919700000499', 'it goes to the phone they have now');

-- ---------- a warden who is gone ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.set_wa_warden(pg_temp.pg(), null);
select pg_temp.as_admin();
select pg_temp.due(pg_temp.tn('c'));
select pg_temp.claim();
select is((pg_temp.a(pg_temp.tn('c'))).error, 'no_access', 'their alert ends');
insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
  values (pg_temp.o(), pg_temp.pg(), pg_temp.tn('t2'), 'food', 'Cold', 'tenant') returning set_config('t.f', id::text, true);
select is((select user_id from public.wa_identities where id = (pg_temp.a(pg_temp.tn('f'))).identity_id),
  '00000000-0000-0000-0000-0000000000f1'::uuid, 'and the owner gets the next complaint');
update public.wa_messages set created_at = now() - interval '91 days' where about_id in (pg_temp.tn('f'), pg_temp.tn('x'));
select public.wa_purge_old_text();
select isnt((pg_temp.a(pg_temp.tn('f'))).params, '{}'::jsonb, 'the 90-day clean-up leaves an alert still being sent');
select is((pg_temp.a(pg_temp.tn('x'))).params, '{}'::jsonb, 'and clears a finished one');

-- ---------- a rent day: thousands waiting ----------
alter table public.bill_events disable trigger bill_events_wa_alert;
select set_config('t.w', pg_temp.pay('w')::text, true);
select is(public.wa_find_missing_alerts(0), 0, 'a run ends when its time is up');
select is(public.wa_find_missing_alerts(), 1, 'and the next one goes on');
-- 350 in front of it that nobody needs any more.
insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, kind, template, params, send_status, next_try_at, dedupe_key, about_id, priority, created_at)
  select 'out', '919700000499', pg_temp.o(), pg_temp.pg(), (pg_temp.a(pg_temp.tn('w'))).identity_id, 'alert', 'payment_to_check', '{}', 'queued', now(), 'payment_to_check:gone:' || n, gen_random_uuid(), 1, now() - interval '1 hour'
  from generate_series(1, 350) n;
select is(pg_temp.claim(), '[]'::jsonb, 'each claim checks only the front of the queue');
select is(pg_temp.claim() -> 0 ->> 'about', current_setting('t.w'), 'and the next gets to what is behind it');

select * from finish();
rollback;
