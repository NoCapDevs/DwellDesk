-- WhatsApp task 14: every morning, are WhatsApp's figures the website's?
-- Spec: docs/specs/2026-12-26-wa-task-14-release/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(28);

-- Only this file's PGs are live.
update public.properties set live_at = null where live_at is not null;
update public.wa_settings set assistant_on = true, messages_on = true where id;
delete from public.wa_figure_checks;
delete from public.wa_warnings;
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner@f.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'warden@f.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'other@f.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f4', 'founder@f.test', now(), 'authenticated', 'authenticated');
insert into public.founders (user_id) values ('00000000-0000-0000-0000-0000000000f4');

create function pg_temp.as_user(n text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.tn(n text) returns uuid language sql as $$ select current_setting('t.' || n)::uuid $$;
create function pg_temp.put(n text, v text) returns void language sql as $$ select set_config('t.' || n, v, true) $$;
create function pg_temp.d(n integer) returns date language sql as $$ select public.today_ist() + n $$;
create function pg_temp.bed(p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id join public.floors f on f.id = r.floor_id
  where r.name = split_part(p_label, '-', 1) and b.label = split_part(p_label, '-', 2) and f.property_id = pg_temp.tn('p1');
$$;
create function pg_temp.stay(n text, p_bed text) returns void language sql as $$
  select pg_temp.put(n, public.add_tenant(pg_temp.bed(p_bed), 'Resident ' || n, '+91980000' || lpad((abs(hashtext(n)) % 10000)::text, 4, '0'), null, '2026-09-01', 900000)::text);
$$;
create function pg_temp.bill(n text, p_due date, p_amount bigint) returns void language sql as $$
  select public.add_charge(pg_temp.tn(n), 'Rent', p_amount, p_due);
$$;
create function pg_temp.web(p text) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(k, v) filter (where k not like 'each:%'), '{}') from jsonb_each(public.wa_web_figures(pg_temp.tn(p), '00000000-0000-0000-0000-0000000000f1')) x(k, v);
$$;
create function pg_temp.differs(p text) returns jsonb language sql as $$
  select public.wa_figure_differences(pg_temp.tn(p), '00000000-0000-0000-0000-0000000000f1');
$$;
-- The figures that differ in the last check, for one PG.
create function pg_temp.found(p text) returns text language sql as $$
  select string_agg(distinct split_part(f ->> 'figure', ':', 1), ' ' order by split_part(f ->> 'figure', ':', 1))
  from (select different from public.wa_figure_checks order by checked_at desc, id desc limit 1) c,
    jsonb_array_elements(c.different) x, jsonb_array_elements(x -> 'figures') f where (x ->> 'property_id')::uuid = pg_temp.tn(p);
$$;

-- ---------- a PG with a bit of everything ----------
select pg_temp.as_user('f1');
select pg_temp.put('org', public.create_organization('Figure PG')::text);
select pg_temp.put('p1', public.create_property(pg_temp.tn('org'), 'Bandra', 'Mumbai', null)::text);
select pg_temp.put('p2', public.create_property(pg_temp.tn('org'), 'Powai', 'Mumbai', null)::text);
select public.add_rooms_bulk(pg_temp.tn('p1'), 'Floor 1', '[{"name":"101","beds":4},{"name":"102","beds":4},{"name":"103","beds":2}]'::jsonb);
select public.add_rooms_bulk(pg_temp.tn('p2'), 'Floor 1', '[{"name":"901","beds":2}]'::jsonb);
select pg_temp.stay('late', '101-A'), pg_temp.stay('part', '101-B'), pg_temp.stay('ahead', '101-C'), pg_temp.stay('gone', '101-D'),
       pg_temp.stay('fixed', '102-A'), pg_temp.stay('left', '102-B'), pg_temp.stay('asked', '102-C');
select pg_temp.put('soon', public.add_tenant(pg_temp.bed('102-D'), 'Joining Soon', '+919811100001', null, pg_temp.d(3), 900000)::text);
-- Late; part-paid over two bills; paid ahead; owes after leaving; a wrong bill cancelled.
select pg_temp.bill('late', pg_temp.d(-40), 900000), pg_temp.bill('late', pg_temp.d(-10), 950000), pg_temp.bill('late', pg_temp.d(20), 950000);
select pg_temp.bill('part', pg_temp.d(-2), 500000), pg_temp.bill('part', pg_temp.d(5), 400000);
select pg_temp.bill('ahead', pg_temp.d(-1), 100000), pg_temp.bill('gone', pg_temp.d(-30), 70000);
select pg_temp.bill('fixed', pg_temp.d(-5), 330000), pg_temp.bill('fixed', pg_temp.d(9), 120000);
select public.cancel_line((select id from public.invoice_lines where tenancy_id = pg_temp.tn('fixed') and amount = 330000), 'Wrong bill');
select public.record_payment(pg_temp.tn('late'), 900000, 'upi', '123456789012', date_trunc('month', public.today_ist())::date - 1);
select public.record_payment(pg_temp.tn('part'), 200000, 'cash', null, public.today_ist());
select public.record_payment(pg_temp.tn('part'), 350000, 'cash', null, date_trunc('month', public.today_ist())::date);
select public.record_payment(pg_temp.tn('ahead'), 300000, 'cash', null, public.today_ist());
select pg_temp.as_admin();
update public.bed_assignments set to_date = pg_temp.d(-1) where tenancy_id in (pg_temp.tn('gone'), pg_temp.tn('left'));
update public.bed_assignments set to_date = pg_temp.d(6) where tenancy_id = pg_temp.tn('part');
insert into public.memberships (org_id, user_id, role) values (pg_temp.tn('org'), '00000000-0000-0000-0000-0000000000f2', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, pg_temp.tn('p1') from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000f2';
-- With the warden: two cash entries, one more sent back, and a UPI payment.
select pg_temp.as_user('f2');
select public.record_payment(pg_temp.tn('late'), 110000, 'cash', null, public.today_ist());
select public.record_payment(pg_temp.tn('part'), 220000, 'cash', null, public.today_ist());
select pg_temp.put('back', public.record_payment(pg_temp.tn('part'), 440000, 'cash', null, public.today_ist())::text);
select public.record_payment(pg_temp.tn('gone'), 70000, 'upi', '123456789013', public.today_ist());
select public.staff_raise_complaint(pg_temp.tn('late'), 'plumbing', 'Tap'), public.staff_raise_complaint(pg_temp.tn('part'), 'wifi', 'Slow'),
       public.staff_raise_complaint(pg_temp.tn('part'), 'wifi', 'Down');
select pg_temp.as_admin();
update public.payments set status = 'rejected', decided_at = now(), decided_by = '00000000-0000-0000-0000-0000000000f1' where id = pg_temp.tn('back');
update public.complaints set created_at = now() - interval '3 days' where tenancy_id = pg_temp.tn('late');
update public.complaints set status = 'fixed', fixed_at = now() where id = (select id from public.complaints where tenancy_id = pg_temp.tn('part') order by id desc limit 1);
update public.tenancies set notice_request_on = pg_temp.d(30), notice_requested_at = now() where id = pg_temp.tn('asked');
-- Two joined by link: one waits for the owner, one booking was cancelled.
do $$
declare n text; v_i uuid;
begin
  foreach n in array array['soon', 'left'] loop
    insert into public.invites (org_id, property_id, bed_id, join_date, monthly_rent, deposit, token_hash, created_by, created_role, expires_at, used_at, tenancy_id)
    values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.bed('102-B'), public.today_ist(), 900000, 0, extensions.digest(n, 'sha256'),
            '00000000-0000-0000-0000-0000000000f2', 'warden', now(), now(), pg_temp.tn(n)) returning id into v_i;
    insert into public.rate_decisions (org_id, property_id, tenancy_id, invite_id, standard_rent, offered_rent, asked_by)
    values (pg_temp.tn('org'), pg_temp.tn('p1'), pg_temp.tn(n), v_i, 900000, 900000, '00000000-0000-0000-0000-0000000000f2');
  end loop;
end $$;
update public.tenancies set status = 'cancelled' where id = pg_temp.tn('left');

-- ---------- nothing differs ----------
-- By the month of the bill, so it depends on today's date; rent_requests.test.sql works it out by hand.
select pg_temp.as_user('f1');
select pg_temp.put('collected', (select collected::text from public.rent_month(pg_temp.tn('p1'), public.today_ist())));
select pg_temp.as_admin();
select is(pg_temp.web('p1'), jsonb_build_object(
  'beds', 10, 'filled', 5, 'empty', 4, 'leaving', 1, 'collected', current_setting('t.collected')::bigint, 'payments', 3, 'cash', 330000, 'cash_count', 2,
  'owed', 1900000 + 350000 + 70000 + 120000, 'owing', 4, 'late', 2, 'overdue', 950000 + 70000,
  'rates', 1, 'notices', 1, 'residents', 0, 'complaints', 2, 'old_complaints', 1), 'the website''s figures, worked out by hand');
select is(pg_temp.differs('p1'), '[]', 'WhatsApp gives the same');
select is((select count(*)::int from jsonb_object_keys(public.wa_own_figures(pg_temp.tn('p1'), '00000000-0000-0000-0000-0000000000f1')) k where k like 'each:%'), 4, 'each resident who owes is compared too');
select is(pg_temp.differs('p2'), '[]', 'an empty PG');
select is(current_user::text || coalesce(current_setting('request.jwt.claims', true), ''), 'postgres', 'back to who we were');
select isnt(public.wa_figure_differences(pg_temp.tn('p1'), '00000000-0000-0000-0000-0000000000f3'), '[]', 'the website side is what this person may see: nothing, for a stranger');

-- ---------- each morning ----------
select is(public.wa_check_figures(), '0 PGs checked, 0 different', 'a PG still being set up is left out');
update public.properties set live_at = now() where org_id = pg_temp.tn('org');
select is(public.wa_check_figures(), '2 PGs checked, 0 different', 'with or without WhatsApp');
select is((select count(*)::int from public.wa_warnings), 0, 'nothing to warn about');
select is((select schedule from cron.job where jobname = 'wa-figures'), '30 0 * * *', 'at 6 in the morning, India time');

-- ---------- a fault on WhatsApp's side: one rupee, one resident ----------
do $$ begin
  execute replace(replace(pg_get_functiondef('public.rent_owed(uuid)'::regprocedure), 'b.bed, o.due,',
    format('b.bed, (o.due + case when o.tenancy_id = %L then 100 else 0 end)::bigint,', pg_temp.tn('part'))), 'CREATE OR REPLACE', 'create or replace');
end $$;
select is(pg_temp.differs('p1'), jsonb_build_array(
  jsonb_build_object('figure', 'each:' || pg_temp.tn('part'), 'web', jsonb_build_array(350000, pg_temp.d(5)), 'whatsapp', jsonb_build_array(350100, pg_temp.d(5))),
  jsonb_build_object('figure', 'owed', 'web', 2440000, 'whatsapp', 2440100)), 'found, with both values');
update public.wa_figure_checks set checked_at = now() - interval '1 day';
select is(public.wa_check_figures(), '2 PGs checked, 1 different', 'counted');
select is(pg_temp.found('p1'), 'each owed', 'and named');
select is(pg_temp.found('p2'), null, 'the other PG is fine');
select is((select jsonb_agg(jsonb_build_array(kind, amount, pg_ids)) from public.wa_warnings), jsonb_build_array(jsonb_build_array('figures', 1, jsonb_build_array(pg_temp.tn('p1')))), 'founders are warned');

-- ---------- the founder page ----------
select pg_temp.as_user('f4');
select is(public.founder_overview() -> 'figures', jsonb_build_object('at', now(), 'checked', 2, 'live', 2, 'same_since', null,
  'different', '[{"pg": "Bandra", "city": "Mumbai", "figures": ["each", "owed"]}]'::jsonb), 'which PG and which figures, without the amounts');
select pg_temp.as_user('f1');
select throws_ok('select public.founder_overview()', '42501', null, 'owners don''t see it');
select pg_temp.as_admin();

-- ---------- a fault on the website's side ----------
do $$ begin execute replace(pg_get_functiondef('public.rent_owed(uuid)'::regprocedure), '+ case when o.tenancy_id = ', '+ 0 * case when o.tenancy_id = '); end $$;
select is(pg_temp.differs('p1'), '[]', 'repaired');
create policy test_hide on public.payments as restrictive for select to authenticated using (method <> 'upi');
select is((select string_agg(f ->> 'figure', ' ') from jsonb_array_elements(pg_temp.differs('p1')) f), 'each:' || pg_temp.tn('late') || ' overdue owed payments',
  'a payment the owner can''t see');
drop policy test_hide on public.payments;

-- ---------- a check that fails ----------
revoke select on public.complaints from authenticated;
select is(public.wa_check_figures(), '2 PGs checked, 2 different', 'counts as a difference');
select is(pg_temp.found('p2'), 'not_checked', 'and says so');
select is(current_user::text || coalesce(current_setting('request.jwt.claims', true), ''), 'postgres', 'back to who we were');
grant select on public.complaints to authenticated;

-- ---------- no time ----------
update public.wa_figure_checks set checked_at = checked_at - interval '1 day';
select is(public.wa_check_figures(0), '0 PGs checked, 0 different', 'no time left');
select is((select checked || ' of ' || live from public.wa_figure_checks order by checked_at desc limit 1), '0 of 2', 'and the page can say so');

-- ---------- since when nothing has differed ----------
delete from public.wa_figure_checks;
insert into public.wa_figure_checks (checked_at, checked, live, different) values
  (now() - interval '5 days', 2, 2, '[]'), (now() - interval '4 days', 2, 2, jsonb_build_array(jsonb_build_object('property_id', pg_temp.tn('p2'), 'figures', '[{"figure":"beds"}]'::jsonb))),
  (now() - interval '3 days', 2, 2, '[]'), (now() - interval '2 days', 2, 2, '[]');
select is(public.wa_figures_now() - 'at', jsonb_build_object('checked', 2, 'live', 2, 'different', '[]'::jsonb, 'same_since', now() - interval '3 days'), 'the first check after the last difference');
delete from public.wa_figure_checks;
select is(public.wa_figures_now(), null, 'before the first check');

-- ---------- closed to the app ----------
do $$
declare r text; q text; n integer := 0;
begin
  foreach r in array array['anon', 'authenticated'] loop
    perform set_config('role', r, true);
    foreach q in array array['select public.wa_check_figures()', 'select public.wa_web_figures(null, null)', 'select public.wa_own_figures(null, null)',
      'select public.wa_figure_differences(null, null)', 'select public.wa_figures_now()', 'select * from public.wa_figure_checks',
      'select public.wa_answer_for(null, null, ''owner'', ''today'')'] loop
      begin
        execute q;
      exception when insufficient_privilege then n := n + 1;
      end;
    end loop;
    perform set_config('role', 'postgres', true);
  end loop;
  perform pg_temp.put('closed', n::text);
end $$;
select is(current_setting('t.closed'), '14', 'none of it can be read or run from the app');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.wa_figure_checks'::regclass), 'row security, forced');

select * from finish();
rollback;
