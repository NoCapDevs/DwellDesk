-- WhatsApp task 9: record cash, approvals, complaint fixed. Same records as the web.
-- Spec: docs/specs/2026-12-26-wa-task-9-actions/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(63);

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
select set_config('t.org', public.create_organization('Action PG')::text, true);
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
-- plpgsql, so a read-only function sees the message made in the same statement.
create function pg_temp.list(p_msg uuid, p_page integer default 1) returns jsonb language plpgsql as $$ begin return public.wa_approvals(pg_temp.k(), p_msg, p_page); end $$;
create function pg_temp.waiting(p_msg uuid) returns boolean language plpgsql as $$ begin return public.wa_waiting(pg_temp.k(), p_msg); end $$;
create function pg_temp.open(p_msg uuid, p_room text) returns integer language plpgsql as $$ begin return public.wa_open_complaints(pg_temp.k(), p_msg, p_room) ->> 'count'; end $$;
create function pg_temp.see(p_msg uuid, p_what text, n text) returns jsonb language plpgsql as $$ begin return public.wa_approval(pg_temp.k(), p_msg, p_what, pg_temp.tn(n)); end $$;
create function pg_temp.decide(p_msg uuid, p_what text, n text, p_do text, p_why text default null) returns jsonb language sql as $$
  select public.wa_decide(pg_temp.k(), p_msg, p_what, pg_temp.tn(n), p_do, p_why) $$;
create function pg_temp.pay(n text) returns text language sql as $$ select status::text || coalesce(' ' || reject_reason, '') from public.payments where id = pg_temp.tn(n) $$;

-- ---------- which Rahul: the amount is kept, each question is its own ----------
select set_config('t.m', pg_temp.msg('w')::text, true);
select set_config('t.draft', public.wa_ask_action(pg_temp.k(), pg_temp.tn('m'), 'cash_draft', '{"amount":600000}') ->> 'id', true);
select is(pg_temp.tap('w', 'draft'), 'stale', 'a choice between two people can''t be confirmed');
select is(pg_temp.waiting(pg_temp.msg('w')), false, 'and isn''t a question yet');
create function pg_temp.pick(p_tenancy uuid) returns jsonb language sql as $$
  select public.wa_ask_action(pg_temp.k(), pg_temp.msg('w', 'p1'), 'record_cash', jsonb_build_object('draft', pg_temp.tn('draft'), 'tenancy_id', p_tenancy)) $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.rahul2', public.add_tenant(pg_temp.bed('204-B'), 'Rahul Mehta', '+919800000803', null, '2026-09-01', 900000)::text, true);
select pg_temp.as_admin();
select set_config('t.q1', pg_temp.pick(pg_temp.tn('rahul')) ->> 'id', true);
select set_config('t.q2', pg_temp.pick(pg_temp.tn('rahul2')) ->> 'id', true);
select is(pg_temp.tap('w', 'q1'), 'saved', 'the first question, after picking the other Rahul as well');
select results_eq($$ select tenancy_id, amount from public.payments where org_id = pg_temp.tn('org') $$,
  $$ select pg_temp.tn('rahul'), 600000::bigint $$, 'still saves the first Rahul');
select is(pg_temp.pick(pg_temp.tn('other')) ->> 'status', 'gone', 'nobody from another PG');
update public.wa_pending_actions set expires_at = now() where id = pg_temp.tn('draft');
select is(pg_temp.pick(pg_temp.tn('rahul')) ->> 'status', 'expired', 'the choice expires as well');

-- ---------- the same record as on the web ----------
create function pg_temp.fields(p_row jsonb, p_kind text) returns jsonb language sql as $$
  select p_row - array['id', 'created_at', 'updated_at', 'decided_at', 'fixed_at', 'complaint_id', 'channel'] $$;
select set_config('t.wa', (select id::text from public.payments where org_id = pg_temp.tn('org')), true);
select pg_temp.warden();
select set_config('t.web', public.record_payment(pg_temp.tn('rahul'), 600000, 'cash', null, public.today_ist())::text, true);
select pg_temp.as_admin();
select is(pg_temp.fields((select to_jsonb(p) from public.payments p where id = pg_temp.tn('wa')), 'p'),
          pg_temp.fields((select to_jsonb(p) from public.payments p where id = pg_temp.tn('web')), 'p'), 'recorded cash: every field is the same');

-- ---------- approvals: the list ----------
select is(pg_temp.list(pg_temp.msg('w')), '{"status":"not_owner"}'::jsonb, 'a warden sees no list');
select set_config('t.l', pg_temp.list(pg_temp.msg('o'))::text, true);
select is((current_setting('t.l')::jsonb ->> 'count')::integer, 2, 'the owner sees both');
select is(current_setting('t.l')::jsonb #- '{rows,1}' #- '{rows,0,id}', jsonb_build_object('status', 'ok', 'count', 2, 'more', false, 'notices', 0, 'rows',
  jsonb_build_array(jsonb_build_object('what', 'payment', 'state', 'waiting', 'name', 'Rahul Verma', 'room', '204', 'amount', 600000,
    'method', 'cash', 'upi_ref', null, 'paid_on', public.today_ist(), 'by', 'Suresh Patil'))), 'with what is needed to decide');

-- ---------- approve, once ----------
select set_config('t.m', pg_temp.msg('o', 'p1')::text, true);
select is(pg_temp.decide(pg_temp.tn('m'), 'payment', 'wa', 'approve') ->> 'status', 'done', 'approve');
select is(pg_temp.pay('wa'), 'confirmed', 'is a confirmed payment');
select is(pg_temp.decide(pg_temp.tn('m'), 'payment', 'wa', 'approve') ->> 'status', 'done', 'a retry of the same tap says done');
select set_config('t.r', pg_temp.decide(pg_temp.msg('o', 'p1'), 'payment', 'wa', 'approve')::text, true);
select is(current_setting('t.r')::jsonb ->> 'status', 'handled', 'a second tap changes nothing');
select is((current_setting('t.r')::jsonb #> '{item,handled}') - 'at', '{"by":"Meera Shah","me":true,"channel":"whatsapp"}'::jsonb, 'and says who did it, and where');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'payment', 'wa', 'back', 'amount') #>> '{item,state}', 'approved', 'an approved one can''t be sent back here');
select is((select count(*) from public.receipts where payment_id = pg_temp.tn('wa')), 1::bigint, 'one receipt');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.decide_payment(pg_temp.tn('web'), true);
select pg_temp.as_admin();
select is(pg_temp.fields((select to_jsonb(p) from public.payments p where id = pg_temp.tn('wa')), 'p'),
          pg_temp.fields((select to_jsonb(p) from public.payments p where id = pg_temp.tn('web')), 'p'), 'approved: every field is the same as on the web');
select is(pg_temp.see(pg_temp.msg('o', 'p1'), 'payment', 'web') #>> '{item,handled,channel}', 'web', 'the other one was handled on the web');
select results_eq($$ select action, channel, actor_id from public.audit_log where entity_id = pg_temp.tn('wa') order by action $$,
  $$ values ('payment.confirmed', 'whatsapp', '00000000-0000-0000-0000-0000000000f1'::uuid), ('payment.recorded', 'whatsapp', '00000000-0000-0000-0000-0000000000f2'::uuid) $$, 'both steps are in the audit log');

-- ---------- send back ----------
select pg_temp.warden();
select set_config('t.b1', public.record_payment(pg_temp.tn('rahul'), 100000, 'cash', null, public.today_ist())::text, true);
select set_config('t.b2', public.record_payment(pg_temp.tn('rahul'), 100000, 'upi', '412345678901', public.today_ist())::text, true);
select pg_temp.as_admin();
select is(pg_temp.decide(pg_temp.msg('w', 'p1'), 'payment', 'b1', 'approve'), '{"status":"not_owner"}'::jsonb, 'a warden can''t approve with a made-up button');
select is(pg_temp.see(pg_temp.msg('w', 'p1'), 'payment', 'b1'), '{"status":"not_owner"}'::jsonb, 'or look');
select throws_ok($$ select pg_temp.decide(pg_temp.msg('o', 'p1'), 'payment', 'b1', 'back', 'because') $$, '22023', 'Unknown decision', 'only the three reasons');
select throws_ok($$ select pg_temp.decide(pg_temp.msg('o', 'p1'), 'payment', 'b1', 'back') $$, '22023', 'Unknown decision', 'and never without one');
select is(pg_temp.pay('b1'), 'pending', 'still waiting');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'payment', 'b1', 'back', 'tenant') ->> 'reason', 'Wrong tenant', 'send back');
select is(pg_temp.pay('b1'), 'rejected Wrong tenant', 'is a payment not received, with the reason');
select is(pg_temp.decide(pg_temp.msg('o', 'p2'), 'payment', 'b2', 'approve'), '{"status":"stale"}'::jsonb, 'not under another PG');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'payment', 'org', 'approve'), '{"status":"stale"}'::jsonb, 'a made-up id');

-- ---------- a handover is one item ----------
select pg_temp.warden();
select set_config('t.h', public.record_cash_handover(pg_temp.tn('p1'), public.today_ist(), jsonb_build_array(
  jsonb_build_object('tenancy_id', pg_temp.tn('rahul'), 'amount', 200000), jsonb_build_object('tenancy_id', pg_temp.tn('rahul2'), 'amount', 300000)), '')::text, true);
select pg_temp.as_admin();
select is((pg_temp.list(pg_temp.msg('o')) ->> 'count')::integer, 2, 'the UPI entry and the handover, not its two payments');
select is(pg_temp.see(pg_temp.msg('o', 'p1'), 'handover', 'h') -> 'item' #- '{id}', jsonb_build_object('what', 'handover', 'state', 'waiting', 'by', 'Suresh Patil',
  'handed_on', public.today_ist(), 'count', 2, 'amount', 500000, 'rows', '[{"name":"Rahul Mehta","amount":300000},{"name":"Rahul Verma","amount":200000}]'::jsonb), 'who, how many and how much');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.decide_payment((select id from public.payments where handover_id = pg_temp.tn('h') and amount = 200000), false, 'Short');
select pg_temp.as_admin();
select is((pg_temp.decide(pg_temp.msg('o', 'p1'), 'handover', 'h', 'approve') #>> '{item,amount}')::bigint, 300000::bigint, 'approves only what still waits');
select is((select string_agg(status::text, ',' order by amount) from public.payments where handover_id = pg_temp.tn('h')), 'rejected,confirmed', 'what was sent back stays so');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'handover', 'h', 'approve') #>> '{item,handled,channel}', 'whatsapp', 'then it is handled');

-- ---------- new residents ----------
create function pg_temp.joiner(n text, p_rent bigint, p_offered bigint) returns void language plpgsql as $$
declare v_t uuid; v_i uuid;
begin
  perform public.add_rooms_bulk(pg_temp.tn('p1'), 'Floor ' || n, jsonb_build_array(jsonb_build_object('name', n, 'beds', 1)));
  v_t := public.add_tenant(pg_temp.bed(n || '-A'), 'Aditi ' || n, '+9198000009' || right(n, 2), null, public.today_ist(), p_rent);
  perform pg_temp.as_admin();
  insert into public.invites (org_id, property_id, bed_id, join_date, monthly_rent, deposit, token_hash, created_by, created_role, expires_at, used_at, tenancy_id)
  values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.bed(n || '-A'), public.today_ist(), p_offered, 1800000, extensions.digest(n, 'sha256'),
          '00000000-0000-0000-0000-0000000000f2', 'warden', now(), now(), v_t) returning id into v_i;
  insert into public.rate_decisions (org_id, property_id, tenancy_id, invite_id, standard_rent, offered_rent, asked_by)
  values (pg_temp.tn('org'), pg_temp.tn('p1'), v_t, v_i, 900000, p_offered, '00000000-0000-0000-0000-0000000000f2');
  perform set_config('t.j' || n, (select id::text from public.rate_decisions where tenancy_id = v_t), true);
  perform set_config('t.t' || n, v_t::text, true);
  perform pg_temp.owner();
end; $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.joiner('301', 900000, 900000), pg_temp.joiner('302', 900000, 850000), pg_temp.joiner('303', 900000, 900000);
select pg_temp.as_admin();
select is((select count(*) from public.wa_messages where about_id in (pg_temp.tn('j301'), pg_temp.tn('j303'))), 2::bigint, 'the owner is told about each new resident, at the standard rent too');
select is(pg_temp.see(pg_temp.msg('o', 'p1'), 'resident', 'j302') -> 'item' #- '{id}', jsonb_build_object('what', 'resident', 'state', 'waiting', 'name', 'Aditi 302', 'room', '302',
  'tenancy_id', pg_temp.tn('t302'), 'rent', 850000, 'standard', 900000, 'deposit', 1800000, 'joining_on', public.today_ist(), 'by', 'Suresh Patil'), 'the terms, and who set them');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'resident', 'j301', 'approve') ->> 'status', 'done', 'approve at the standard rent');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'resident', 'j302', 'flag') ->> 'status', 'done', 'flag');
select is((select monthly_rent from public.tenancy_terms where tenancy_id = pg_temp.tn('t302')), 900000::bigint, 'bills stay on the standard rent');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'resident', 'j302', 'flag') ->> 'status', 'handled', 'flagged once');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'resident', 'j302', 'approve') ->> 'status', 'done', 'and approved later');
select is((select monthly_rent from public.tenancy_terms where tenancy_id = pg_temp.tn('t302')), 850000::bigint, 'now the agreed rent');
update public.tenancies set status = 'cancelled' where id = pg_temp.tn('t303');
select is((pg_temp.list(pg_temp.msg('o')) ->> 'count')::integer, 1, 'a cancelled booking isn''t waiting');
select is(pg_temp.decide(pg_temp.msg('o', 'p1'), 'resident', 'j303', 'approve') ->> 'status', 'stale', 'or decidable');
select throws_ok($$ select pg_temp.decide(pg_temp.msg('o', 'p1'), 'resident', 'j303', 'back', 'money') $$, '22023', 'Unknown decision', 'a person isn''t sent back');

-- ---------- pages ----------
insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, recorded_by, recorded_role)
  select pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn('rahul'), 100 * n, 'cash', public.today_ist(), '00000000-0000-0000-0000-0000000000f2', 'warden' from generate_series(1, 9) n;
select set_config('t.m', pg_temp.msg('o')::text, true);
select results_eq($$ select jsonb_array_length(l -> 'rows'), l -> 'more', (l ->> 'count')::integer from generate_series(1, 3) p, pg_temp.list(pg_temp.tn('m'), p) l order by p $$,
  $$ values (9, 'true'::jsonb, 10), (1, 'false'::jsonb, 10), (0, 'false'::jsonb, 10) $$, 'nine to a page');

-- ---------- complaint fixed ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.c1', public.staff_raise_complaint(pg_temp.tn('rahul'), 'plumbing', 'Geyser not working')::text, true);
select set_config('t.c2', public.staff_raise_complaint(pg_temp.tn('rahul'), 'wifi', 'Slow')::text, true);
select set_config('t.c3', public.staff_raise_complaint(pg_temp.tn('other'), 'wifi', 'Other PG')::text, true);
select pg_temp.as_admin();
select is(pg_temp.open(pg_temp.msg('w'), '204'), 2, 'the room''s open complaints');
select is(pg_temp.open(pg_temp.msg('w'), null), 2, 'or the PG''s, never another PG''s');
create function pg_temp.fix(n text, p_who text default 'w') returns jsonb language sql as $$
  select public.wa_ask_action(pg_temp.k(), pg_temp.msg(p_who), 'complaint_fixed', jsonb_build_object('complaint_id', pg_temp.tn(n))) $$;
select is(pg_temp.fix('c3') ->> 'status', 'gone', 'not another PG''s');
select set_config('t.f1', pg_temp.fix('c1') ->> 'id', true);
select set_config('t.f1b', pg_temp.fix('c1') ->> 'id', true);
select is((select status::text from public.complaints where id = pg_temp.tn('c1')), 'open', 'asking changes nothing');
select is(pg_temp.tap('w', 'f1'), 'saved', 'Confirm marks it fixed');
select is(pg_temp.tap('w', 'f1b'), 'refused', 'another question about the same one changes nothing');
select is(pg_temp.fix('c1') ->> 'status', 'already_fixed', 'and it says so when asked again');
select pg_temp.warden();
select public.update_complaint(pg_temp.tn('c2'), 'fixed', 'Marked fixed on WhatsApp');
select pg_temp.as_admin();
select is(pg_temp.fields((select to_jsonb(u) from public.complaint_updates u where complaint_id = pg_temp.tn('c1') and status = 'fixed'), 'u'),
          pg_temp.fields((select to_jsonb(u) from public.complaint_updates u where complaint_id = pg_temp.tn('c2') and status = 'fixed'), 'u'), 'the update is the same as the web''s');
select results_eq($$ select channel from public.complaint_updates where complaint_id in (pg_temp.tn('c1'), pg_temp.tn('c2')) and status = 'fixed' order by complaint_id = pg_temp.tn('c2') $$,
  $$ values ('whatsapp'), ('web') $$, 'apart from where it was done');

-- ---------- the room a message names ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.add_rooms_bulk(pg_temp.tn('p1'), 'Floor 5', '[{"name":"501","beds":1}]'::jsonb);
select public.move_tenant(pg_temp.tn('rahul'), pg_temp.bed('501-A'), public.today_ist() + 7);
select pg_temp.as_admin();
select is(public.wa_room_of(pg_temp.tn('rahul')), '204', 'changing rooms next week: still in the old one');
update public.bed_assignments set to_date = public.today_ist() - 1 where tenancy_id = pg_temp.tn('rahul') and to_date is not null;
update public.bed_assignments set from_date = public.today_ist() where tenancy_id = pg_temp.tn('rahul') and to_date is null;
select is(public.wa_room_of(pg_temp.tn('rahul')), '501', 'and in the new one from the day they move');

-- ---------- closed to everyone else ----------
select is((select count(*) from (values ('wa_act_as(uuid)'), ('wa_act_done(text)'), ('wa_room_of(uuid)'), ('wa_item(uuid,uuid,text,uuid)')) f(n), (values ('anon'), ('authenticated')) r(role)
           where has_function_privilege(r.role, 'public.' || f.n, 'execute')), 0::bigint, 'the helpers are internal');
select throws_ok($$ select public.wa_decide('no', pg_temp.tn('m'), 'payment', pg_temp.tn('b2'), 'approve', null) $$, '42501', 'Not allowed', 'deciding needs the key');
select throws_ok($$ select public.wa_approvals('no', pg_temp.tn('m'), 1) $$, '42501', 'Not allowed', 'so does the list');
select throws_ok($$ select public.wa_approval('no', pg_temp.tn('m'), 'payment', pg_temp.tn('b2')) $$, '42501', 'Not allowed', 'and one item');
select throws_ok($$ select public.wa_open_complaints('no', pg_temp.tn('m'), null) $$, '42501', 'Not allowed', 'and complaints');
select is(auth.uid(), null, 'no access is left behind');

select * from finish();
rollback;
