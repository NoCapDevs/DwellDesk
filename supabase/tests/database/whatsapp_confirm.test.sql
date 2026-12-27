-- WhatsApp task 8: the Confirm step. Saved once, by the right person, or not at all.
-- Spec: docs/specs/2026-12-26-wa-task-8-confirm/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Local leftovers would be claimed too.
update public.wa_messages set work_status = 'done' where work_status is not null;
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
select set_config('t.org', public.create_organization('Confirm PG')::text, true);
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

-- A bill of their own, due next month: cash is always for one bill.
create function pg_temp.owe(p_tenancy uuid, p_amount bigint) returns uuid language plpgsql security definer as $$
declare v uuid;
begin
  insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
    select t.org_id, t.property_id, t.id, 'one_off', public.today_ist() + 20, '00000000-0000-0000-0000-0000000000f1' from public.tenancies t where t.id = p_tenancy returning id into v;
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
    select i.org_id, v, p_tenancy, 'one_off', 'Rent', p_amount, i.created_by from public.invoices i where i.id = v;
  return v;
end $$;
select set_config('t.bill', pg_temp.owe(pg_temp.tn('rahul'), 900000)::text, true), pg_temp.owe(pg_temp.tn('other'), 900000);
-- What a warden recorded, and what is paid.
create or replace function pg_temp.pays() returns integer language sql as $$
  select (select count(*) from public.payments where org_id = pg_temp.tn('org'))::integer
    + (select count(*) from public.rent_requests where org_id = pg_temp.tn('org') and status = 'open' and cash_amount > 0)::integer;
$$;
-- The owner settles it, and there is a new bill.
create function pg_temp.settle() returns void language plpgsql as $$
begin
  update public.rent_requests set status = 'closed', decided_at = now() where org_id = pg_temp.tn('org') and status = 'open';
end $$;

-- ---------- asking ----------
select set_config('t.m', pg_temp.msg('w')::text, true);
select set_config('t.q', pg_temp.ask(pg_temp.tn('m'), pg_temp.tn('rahul'), 600000)::text, true);
select is(current_setting('t.q')::jsonb - 'id',
  '{"status":"asked","action":"record_cash","name":"Rahul Verma","room":"204","amount":600000,"repeated":false}'::jsonb,
  'the question says who, where and how much');
select set_config('t.a', current_setting('t.q')::jsonb ->> 'id', true);
select is(pg_temp.ask(pg_temp.tn('m'), pg_temp.tn('rahul'), 600000) ->> 'id', current_setting('t.a'), 'the same message asks once');
select is(pg_temp.pays(), 0, 'asking saves nothing');
select is(pg_temp.ask(pg_temp.msg('w'), pg_temp.tn('other'), 600000), '{"status":"gone"}'::jsonb, 'nobody from another PG, and no name');
select is(pg_temp.ask(pg_temp.msg('w'), pg_temp.tn('rahul'), 10000100) ->> 'status', 'too_much', 'over 1,00,000 is for the web');
select throws_ok($$ select pg_temp.ask(pg_temp.msg('w'), pg_temp.tn('rahul'), 600050) $$, '22023', 'Bad amount', 'whole rupees only');
select throws_ok($$ select public.wa_ask_action(pg_temp.k(), pg_temp.msg('w'), 'delete_all', '{}') $$, '22023', 'Unknown action', 'only actions we know');

-- ---------- confirming ----------
select set_config('t.m', pg_temp.msg('w', 'p1')::text, true);
select is(pg_temp.run(pg_temp.tn('m'), 'a') - 'at',
  '{"status":"saved","action":"record_cash","name":"Rahul Verma","amount":600000,"waiting":true}'::jsonb, 'Confirm saves it');
select results_eq($$ select r.cash_amount, r.cash_by, b.state, b.rest from public.rent_requests r join public.bill_status b on b.request_id = r.id where r.org_id = pg_temp.tn('org') $$,
  $$ values (600000::bigint, '00000000-0000-0000-0000-0000000000f2'::uuid, 'part_cash', 300000::bigint) $$,
  'as the warden, on their bill; the rest is still due');
select results_eq($$ select actor_id, channel from public.audit_log where org_id = pg_temp.tn('org') and action = 'payment.cash_recorded' $$,
  $$ values ('00000000-0000-0000-0000-0000000000f2'::uuid, 'whatsapp') $$, 'the audit log says who, and that it was WhatsApp');
select is(auth.uid(), null, 'the access used for it is gone');
select public.write_audit(pg_temp.tn('org'), 'test.after', 'x', null);
select is((select channel from public.audit_log where org_id = pg_temp.tn('org') and action = 'test.after'), 'web', 'and so is the channel');
select is(pg_temp.run(pg_temp.tn('m'), 'a') ->> 'status', 'saved', 'a retry of the same tap says saved');
select is(pg_temp.tap('w', 'a'), 'already_saved', 'a second tap says already saved');
select is(pg_temp.tap('w', 'a', false), 'already_saved', 'Cancel afterwards undoes nothing');
select is(pg_temp.pays(), 1, 'one payment in all');
select is(pg_temp.ask(pg_temp.msg('w'), pg_temp.tn('rahul'), 600000), jsonb_build_object('status', 'refused', 'reason', 'Cash is already recorded on their oldest bill. Change it on the web'), 'the same cash again is refused');
select pg_temp.settle();
select is(pg_temp.ask(pg_temp.msg('w'), pg_temp.tn('rahul'), 1000000), jsonb_build_object('status', 'refused', 'reason', 'Only ₹9000 is left on their oldest bill. Record each bill on its own'), 'nor more than the bill');

-- ---------- not confirming ----------
select pg_temp.asked('b', 'w');
select is(pg_temp.tap('w', 'b', false), 'cancelled', 'Cancel');
select is(pg_temp.tap('w', 'b', false), 'cancelled', 'Cancel twice');
select is(pg_temp.tap('w', 'b'), 'was_cancelled', 'Confirm after Cancel saves nothing');
select pg_temp.asked('c', 'w');
update public.wa_pending_actions set expires_at = now() where id = pg_temp.tn('c');
select is(pg_temp.tap('w', 'c'), 'expired', 'too late');
select is(pg_temp.tap('w', 'c', false), 'expired', 'too late to cancel as well');
select pg_temp.asked('d', 'w');
select set_config('t.m', pg_temp.msg('w', 'p1')::text, true);
update public.wa_messages set created_at = now() - interval '1 minute' where id = pg_temp.tn('m');
update public.wa_pending_actions set expires_at = now() where id = pg_temp.tn('d');
select is(pg_temp.run(pg_temp.tn('m'), 'd') ->> 'status', 'saved', 'tapped in time, handled late: still saved');
select is(pg_temp.pays(), 1, 'only that one was added');
select pg_temp.settle();

-- ---------- someone else, another PG, no longer there ----------
select pg_temp.asked('e', 'w');
select is(pg_temp.tap('o', 'e'), 'stale', 'only the person who was asked');
select set_config('t.x', gen_random_uuid()::text, true);
select is(pg_temp.tap('w', 'x'), 'stale', 'a made-up id');
select pg_temp.asked('f', 'o', 100000);
select is(pg_temp.tap('o', 'f', true, 'p2'), 'stale', 'not under another PG');
update public.property_settings set whatsapp_assistant = false where property_id = pg_temp.tn('p1');
select is(pg_temp.tap('o', 'f'), null, 'switched off: nothing');
update public.property_settings set whatsapp_assistant = true where property_id = pg_temp.tn('p1');
select is(pg_temp.pays(), 0, 'still nothing saved');
-- They have moved to the other PG since: the question keeps its own.
update public.wa_identities set active_property_id = pg_temp.tn('p2') where user_id = '00000000-0000-0000-0000-0000000000f1';
select is(pg_temp.run(pg_temp.msg('o', 'p1'), 'f') -> 'waiting', 'false'::jsonb, 'an owner''s entry is confirmed at once');
select is((select property_id from public.payments where org_id = pg_temp.tn('org') and amount = 100000), pg_temp.tn('p1'), 'at the PG in the question');

-- ---------- the web's rules ----------
select set_config('t.m', pg_temp.msg('w')::text, true);
select is(public.wa_waiting(pg_temp.k(), pg_temp.tn('m')), true, 'a question is open');
update public.tenancies set status = 'cancelled' where id = pg_temp.tn('rahul');
select is(pg_temp.run(pg_temp.msg('w', 'p1'), 'e'), '{"status":"refused","reason":"Bill not found"}'::jsonb, 'refused as on the web, in its words');
select is(auth.uid(), null, 'no access is left behind after a refusal');
select is(nullif(current_setting('dwelldesk.channel', true), ''), null, 'nor the channel');
update public.tenancies set status = 'active' where id = pg_temp.tn('rahul');
select set_config('t.m', pg_temp.msg('w', 'p1')::text, true);
delete from public.wa_pg_access where user_id = '00000000-0000-0000-0000-0000000000f2';
select is(pg_temp.run(pg_temp.tn('m'), 'e'), null, 'a removed warden saves nothing');
select is(public.wa_waiting(pg_temp.k(), pg_temp.tn('m')), false, 'and has nothing open');
select is(pg_temp.pays(), 1, 'only the owner''s in the end');

-- ---------- closed to everyone else ----------
select throws_ok($$ select public.wa_run_action('no', pg_temp.tn('m'), pg_temp.tn('e'), true) $$, '42501', 'Not allowed', 'run needs the key');
select throws_ok($$ select public.wa_ask_action('no', pg_temp.tn('m'), 'record_cash', '{}') $$, '42501', 'Not allowed', 'ask needs the key');
select throws_ok($$ select public.wa_waiting('no', pg_temp.tn('m')) $$, '42501', 'Not allowed', 'waiting needs the key');
select ok(not has_function_privilege('authenticated', 'public.wa_sender(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.wa_sender(uuid)', 'execute'), 'the sender lookup is internal');
select ok(not has_table_privilege('authenticated', 'public.wa_pending_actions', 'select')
      and (select relforcerowsecurity from pg_class where oid = 'public.wa_pending_actions'::regclass), 'the questions are closed to app users');
update public.wa_pending_actions set created_at = now() - interval '91 days' where id = pg_temp.tn('a');
select public.wa_purge_old_text();
select is((select count(*) from public.wa_pending_actions where id in (pg_temp.tn('a'), pg_temp.tn('b'))), 1::bigint, 'old questions go after 90 days, newer ones stay');

select * from finish();
rollback;
