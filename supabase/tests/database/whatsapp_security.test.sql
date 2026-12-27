-- WhatsApp task 13: limits, warnings to founders, and that nothing crosses PGs.
-- Spec: docs/specs/2026-12-26-wa-task-13-load-security/spec.md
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
select pg_temp.sw('assistant', true), pg_temp.sw('actions', true), pg_temp.sw('messages', true);
update public.wa_settings set messages_a_minute = 20, warn_failures = 5, warn_wait_minutes = 2, warn_typed = 200, warn_per_resident = 5;
delete from public.wa_warnings;
update public.wa_messages set updated_at = now() - interval '1 day', created_at = now() - interval '3 days';

-- ---------- only with the key ----------
-- Every function the app calls with its key, tried with a wrong one, as the app and as a signed-in user.
create function pg_temp.without_key(p_role text) returns text language plpgsql as $$
declare f record; v text := '';
begin
  for f in select p.oid::regprocedure::text as name, p.proname, p.pronargs,
      (select string_agg('null::' || format_type(t, null), ', ' order by o) from unnest(p.proargtypes) with ordinality a(t, o) where o > 1) as rest
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proargnames[1] = 'p_key' order by 1 loop
    perform set_config('role', p_role, true);
    begin
      execute format('select public.%I(%s)', f.proname, concat_ws(', ', quote_literal('not-the-key-0123456789abcdef012345'), f.rest));
      v := v || f.name || ' ';
    exception when insufficient_privilege then null;
    end;
    perform set_config('role', 'postgres', true);
  end loop;
  return v;
end $$;
select is(pg_temp.without_key('anon'), '', 'every key-checked function refuses a wrong key');
select is(pg_temp.without_key('authenticated'), '', 'also from a signed-in user');
select ok((select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proargnames[1] = 'p_key') >= 25, 'all of them were tried');
select is((select string_agg(p.proname, ', ' order by 1) from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname like 'wa\_%' and has_function_privilege('anon', p.oid, 'execute')
    and p.proargnames[1] is distinct from 'p_key'), 'wa_open_view', 'and nothing else is open but the View link');
select is((select array_agg(relname::text collate "default") from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
  and (relname like 'wa\_%' or relname like 'founder%') and not (relrowsecurity and relforcerowsecurity)), null, 'row-level security is forced on every table');
select is((select array_agg(relname::text collate "default") from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
  and (relname like 'wa\_%' or relname like 'founder%') and (has_table_privilege('anon', oid, 'select') or has_table_privilege('authenticated', oid, 'select'))), array['wa_pg_access'], 'no app user reads them, but who has access at their own PG');

-- ---------- nothing crosses PGs ----------
-- Neha's PG, with one of everything that has a button.
select pg_temp.as_user('f4');
select pg_temp.put('org', public.create_organization('Other PG')::text), pg_temp.put('org1', pg_temp.tn('org')::text);
select pg_temp.put('x', public.create_property(pg_temp.tn('org'), 'Zenith', 'Pune', null)::text);
select public.add_rooms_bulk(pg_temp.tn('x'), 'Floor 1', '[{"name":"777","beds":2}]'::jsonb);
select pg_temp.put('zoya', public.add_tenant(pg_temp.bed('777', 'A'), 'Zoya Secret', '+919800000977', null, '2026-09-01', 7770000)::text);
select public.add_charge(pg_temp.tn('zoya'), 'Laundry', 777000, public.today_ist());
select pg_temp.as_admin();
update public.properties set live_at = now() where id = pg_temp.tn('x');
insert into public.property_settings (property_id, org_id) values (pg_temp.tn('x'), pg_temp.tn('org')) on conflict do nothing;
update public.property_settings set whatsapp_assistant = true, whatsapp_actions = true where property_id = pg_temp.tn('x');
with p as (insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, note, status, recorded_by, recorded_role)
  values (pg_temp.tn('org'), pg_temp.tn('x'), pg_temp.tn('zoya'), 777000, 'cash', public.today_ist(), 'x', 'pending', '00000000-0000-0000-0000-0000000000f4', 'owner') returning id)
select pg_temp.put('xpay', id::text) from p;
with c as (insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role, status)
  values (pg_temp.tn('org'), pg_temp.tn('x'), pg_temp.tn('zoya'), 'wifi', 'Secretnote', 'tenant', 'open') returning id)
select pg_temp.put('xcomplaint', id::text) from c;
insert into public.wa_identities (user_id, wa_id, linked_at, consent_at, active_property_id)
  values ('00000000-0000-0000-0000-0000000000f4', '919700000904', now(), now(), pg_temp.tn('x'));
insert into public.wa_pg_access (org_id, property_id, role, user_id) values (pg_temp.tn('org'), pg_temp.tn('x'), 'owner', '00000000-0000-0000-0000-0000000000f4');
-- Her own question, waiting for Confirm.
select pg_temp.msg('919700000904', 'x');
select pg_temp.put('xask', public.wa_ask_action(pg_temp.k(), pg_temp.tn('last'), 'record_cash', jsonb_build_object('tenancy_id', pg_temp.tn('zoya'), 'amount', 100000)) ->> 'id');
select isnt(current_setting('t.xask'), '', 'her own works');

-- Each button's id, tried by someone from another PG: what they get back, all together.
create function pg_temp.attack(p_from text) returns text language plpgsql security definer as $$
declare
  k text := pg_temp.k();
  t uuid;
  q text;
  one text;
  v text := '';
begin
  foreach q in array array[
    'public.wa_answer(k, t, ''find_resident'', tn(''zoya''), null)', 'public.wa_answer(k, t, ''find_resident'', null, ''777'')',
    'public.wa_answer(k, t, ''today'', null, null)', 'public.wa_answer(k, t, ''rent_due'', null, null)', 'public.wa_answer(k, t, ''empty_beds'', null, null)',
    'public.wa_answer(k, t, ''complaints'', null, null)', 'public.wa_answer(k, t, ''cash_with_warden'', null, null)',
    'public.wa_people(k, t)', 'public.wa_pgs(k, t)', 'public.wa_approvals(k, t, 1)', 'public.wa_open_complaints(k, t, null)', 'public.wa_open_complaints(k, t, ''777'')',
    'public.wa_approval(k, t, ''payment'', tn(''xpay''))', 'public.wa_approval(k, t, ''resident'', tn(''zoya''))', 'public.wa_approval(k, t, ''handover'', tn(''xpay''))',
    'public.wa_decide(k, t, ''payment'', tn(''xpay''), ''approve'', null)', 'public.wa_decide(k, t, ''payment'', tn(''xpay''), ''back'', ''money'')',
    'public.wa_decide(k, t, ''resident'', tn(''zoya''), ''approve'', null)', 'public.wa_decide(k, t, ''resident'', tn(''zoya''), ''flag'', null)',
    'public.wa_fix_complaint(k, t, tn(''xcomplaint''))', 'public.wa_ask_action(k, t, ''complaint_fixed'', jsonb_build_object(''complaint_id'', tn(''xcomplaint'')))',
    'public.wa_ask_action(k, t, ''record_cash'', jsonb_build_object(''tenancy_id'', tn(''zoya''), ''amount'', 100000))',
    'public.wa_run_action(k, t, tn(''xask''), true)', 'public.wa_run_action(k, t, tn(''xask''), false)'] loop
    perform pg_temp.msg(p_from, 'x');
    t := pg_temp.tn('last');
    q := replace(replace(q, '(k, t', format('(%L, %L', k, t)), 'tn(', 'pg_temp.tn(');
    begin
      execute 'select (' || q || ')::text' into one;
    exception when others then one := sqlerrm;
    end;
    v := v || case when one in ('[]', '{"rooms": [], "people": [], "warden": null}') then 'nothing' else coalesce(one, 'nothing') end || E'\n';
  end loop;
  return v;
end $$;
create function pg_temp.untouched() returns text language sql security definer as $$
  select concat_ws(' ', (select status from public.payments where id = pg_temp.tn('xpay')), (select status from public.complaints where id = pg_temp.tn('xcomplaint')),
    (select count(*) from public.payments where property_id = pg_temp.tn('x')), (select to_jsonb(a) from public.wa_pending_actions a where id = pg_temp.tn('xask'))) $$;
select pg_temp.put('was', pg_temp.untouched());
update public.wa_settings set messages_a_minute = 1000;
select is(pg_temp.attack('919700000901') ~* 'zoya|zenith|secretnote|777|0977', false, 'an owner learns nothing about another PG from any button');
select is(pg_temp.attack('919700000902') ~* 'zoya|zenith|secretnote|777|0977', false, 'nor does a warden');
select is(pg_temp.attack('919800000901'), repeat(E'nothing\n', 24), 'a resident gets nothing at all');
select is(pg_temp.attack('919800000999'), repeat(E'nothing\n', 24), 'nor an unknown number');
select is(pg_temp.untouched(), current_setting('t.was'), 'and nothing was changed');
select is(pg_temp.attack('919700000904') ~ 'Zoya Secret', true, 'the same buttons work for their own PG');
select pg_temp.as_admin();

-- A warden never gets the total, whatever is asked.
select pg_temp.msg('919700000902', 'total collection');
select is(public.wa_answer(pg_temp.k(), pg_temp.tn('last'), 'today', null, null)::text ~ 'collected|overdue|total', false, 'no totals for a warden');
select is(public.wa_answer(pg_temp.k(), pg_temp.tn('last'), 'rent_due', null, null)::text ~ 'total', false, 'also not in rent due');

-- ---------- 20 messages a minute ----------
update public.wa_settings set messages_a_minute = 20;
create function pg_temp.burst(p_from text, n integer, p_body text default 'today') returns text language plpgsql security definer as $$
declare v text := gen_random_uuid()::text;
begin
  perform public.wa_receive(pg_temp.k(), (select jsonb_agg(jsonb_build_object('id', v || g, 'from', p_from, 'kind', 'text', 'body', p_body) order by g) from generate_series(1, n) g));
  return (select string_agg(x.r || ' ' || x.n, ', ' order by x.r) from (
    select concat_ws(' ', work_status, outcome ->> 'result') as r, count(*) as n from public.wa_messages where wa_message_id like v || '%' group by 1) x);
end $$;
update public.wa_messages set created_at = now() - interval '2 minutes', work_status = case when work_status is not null then 'done' end;
select is(pg_temp.burst('919700000901', 25), 'done limited 4, waiting known 20, waiting slow 1', '20 are answered, one reply says wait, the rest are saved');
select is(pg_temp.burst('919700000901', 3), 'done limited 3', 'not told again in the same minute');
select is(pg_temp.burst('919700000902', 2), 'waiting known 2', 'nobody else is affected');
select is(pg_temp.burst('919700000901', 1, 'STOP'), 'done limited 1', 'STOP past the limit has no reply');
select is((select alerts_on from public.wa_identities where wa_id = '919700000901'), false, 'but it counts');
update public.wa_messages set created_at = now() - interval '61 seconds' where wa_id = '919700000901';
select is(pg_temp.burst('919700000901', 1), 'waiting known 1', 'after a minute they are answered again');
update public.wa_messages set created_at = now() - interval '2 minutes', work_status = 'done' where direction = 'in';
select is(pg_temp.burst('919800000999', 30), 'done limited 9, waiting slow 1, waiting unknown 20', 'the same for a number we don''t know');

-- ---------- warnings ----------
update public.wa_messages set work_status = 'done' where work_status is not null;
create function pg_temp.kinds() returns text language sql security definer as $$ select string_agg(kind || ' ' || amount, ', ' order by kind) from public.wa_warnings $$;
select is(public.wa_watch(), 0, 'nothing wrong');
update public.wa_messages set work_status = 'failed', error = 'crash', updated_at = now()
  where id in (select id from public.wa_messages where wa_id = '919700000901' and direction = 'in' limit 4);
select is(public.wa_watch(), 0, '4 failures: not yet');
update public.wa_messages set work_status = 'failed', error = 'crash', updated_at = now()
  where id in (select id from public.wa_messages where wa_id = '919700000902' and direction = 'in' limit 1);
select is(public.wa_watch(), 1, '5 in 15 minutes: a warning');
select is(public.wa_watch(), 0, 'not again within the hour');
select is(pg_temp.kinds(), 'failures 5', 'with how many');
update public.wa_warnings set created_at = now() - interval '61 minutes';
select is(public.wa_watch(), 1, 'again after an hour, if it goes on');
update public.wa_messages set updated_at = now() - interval '16 minutes' where error = 'crash';
delete from public.wa_warnings;
select is(public.wa_watch(), 0, 'old failures do not count');

select pg_temp.burst('919700000901', 1);
update public.wa_messages set created_at = now() - interval '119 seconds' where work_status = 'waiting';
select is(public.wa_watch(), 0, 'waiting for 2 minutes is the limit');
update public.wa_messages set created_at = now() - interval '3 minutes' where work_status = 'waiting';
select is(public.wa_watch(), 1, 'longer is a warning');
select is(pg_temp.kinds(), 'waiting 3', 'with the minutes');
update public.wa_messages set work_status = 'done' where work_status = 'waiting';
delete from public.wa_warnings;

create function pg_temp.fill(p_pg text, n integer, p_kind text) returns void language sql security definer as $$
  insert into public.wa_messages (org_id, property_id, identity_id, wa_id, direction, kind, send_status, template, params)
  select p.org_id, p.id, i.id, i.wa_id, case p_kind when 'text' then 'in' else 'out' end, p_kind,
    case p_kind when 'alert' then 'sent' end, case p_kind when 'alert' then 'complaint_new' end, case p_kind when 'alert' then '{}'::jsonb end
  from public.properties p, public.wa_identities i, generate_series(1, n) where p.id = pg_temp.tn(p_pg) and i.wa_id = '919700000901' $$;
update public.wa_messages set created_at = now() - interval '3 days';
select pg_temp.fill('p1', 200, 'text');
select is(public.wa_watch(), 0, '200 typed in a day is allowed');
select pg_temp.fill('p1', 1, 'text'), pg_temp.fill('x', 210, 'text');
select is(public.wa_watch(), 1, 'more is a warning');
select is((select pg_ids from public.wa_warnings), array[pg_temp.tn('x'), pg_temp.tn('p1')], 'one for both PGs, the furthest over first');
update public.wa_warnings set created_at = greatest(now() - interval '61 minutes', public.today_ist()::timestamp at time zone 'Asia/Kolkata');
select is(public.wa_watch(), 0, 'each PG once a day');
delete from public.wa_warnings;
update public.wa_messages set created_at = now() - interval '3 days';
select pg_temp.fill('p1', 50, 'alert');
select is(public.wa_watch(), 0, '50 automatic messages at a small PG are allowed');
select pg_temp.fill('p1', 1, 'alert');
select is(public.wa_watch(), 1, 'more is a warning');
select is(pg_temp.kinds(), 'automatic 51', 'with how many');

-- Telling the founders.
delete from public.founders;
insert into public.founders (user_id) values ('00000000-0000-0000-0000-0000000000f4');
update public.wa_settings set email_on = false;
select is(public.wa_claim_warnings(pg_temp.k()), '[]'::jsonb, 'nothing without a mailbox');
update public.wa_messages set work_status = 'done' where work_status is not null;
update public.wa_messages set send_status = 'failed' where kind = 'alert';
delete from vault.secrets where name in ('wa_work_url', 'wa_work_key');
select is(public.wa_tick_if(false), 'idle', 'and the app is left alone');
update public.wa_settings set email_on = true;
select is(public.wa_tick_if(false), 'off', 'with one it is woken, also at night');
select pg_temp.put('w', (public.wa_claim_warnings(pg_temp.k()) -> 0)::text);
select is(current_setting('t.w')::jsonb - 'id', '{"kind": "automatic", "amount": 51, "pg": "Bandra", "others": 0, "to": ["neha@c.test"]}'::jsonb, 'what, how many, which PG, and the founders');
select is(public.wa_claim_warnings(pg_temp.k()), '[]'::jsonb, 'taken once');
update public.wa_warnings set try_at = now();
select is(jsonb_array_length(public.wa_claim_warnings(pg_temp.k())), 1, 'again if we never heard that it went');
select public.wa_warning_sent(pg_temp.k(), (current_setting('t.w')::jsonb ->> 'id')::uuid);
update public.wa_warnings set try_at = now();
select is(public.wa_claim_warnings(pg_temp.k()), '[]'::jsonb, 'not once it went');
update public.wa_warnings set sent_at = null, created_at = now() - interval '61 minutes';
select is(public.wa_claim_warnings(pg_temp.k()), '[]'::jsonb, 'nor when it is old news');
select is((select schedule from cron.job where jobname = 'wa-watch'), '* * * * *', 'checked every minute');

select * from finish();
rollback;
