-- Joining link, ID upload and approval (1.7–1.9). Spec: docs/specs/2026-12-14-joining-and-approval/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(34);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner.a@j.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'owner.b@j.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e3', 'warden@j.test',  now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
$$;
create function pg_temp.bed(p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = '101' and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;
create function pg_temp.join(p_token text, p_phone text) returns jsonb language sql as $$
  select public.submit_joining(p_token, 'Riya Sen', p_phone, 'riya@example.com', 'aadhaar', '2026-12-14', true);
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
set local role postgres;
update public.property_settings set billing_mode = 'calendar', house_rules = 'No guests after 10 pm.'
where property_id = current_setting('t.p1')::uuid;
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000e3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000e3';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select public.create_organization('Lotus Hostel');
set local role postgres;

-- ---------- invites ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select throws_ok(format($$ select public.create_invite(%L, %L, 900000) $$, pg_temp.bed('A'), public.today_ist()),
  '42501', 'Only the owner sets rent and deposit', 'a warden cannot set money');
select set_config('t.w_tok', public.create_invite(pg_temp.bed('A'), public.today_ist()), true);
select is(length(current_setting('t.w_tok')), 43, 'a warden sends a joining link');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok(format($$ select public.create_invite(%L, %L) $$, pg_temp.bed('A'), public.today_ist() - 1),
  '22023', 'Pick a joining date in the next 90 days', 'not in the past');
select set_config('t.tok', public.create_invite(pg_temp.bed('A'), public.today_ist(), 900000, 1000000), true);
set local role postgres;
select is((select count(*)::int from public.invites where bed_id = pg_temp.bed('A') and revoked_at is null), 1,
  'one open link per bed: the new one replaces the old');

select pg_temp.as_anon();
select is(public.join_view(current_setting('t.w_tok')), null, 'the replaced link no longer works');
select is(public.join_view(current_setting('t.tok')) ->> 'state', 'open', 'the link opens the form');
select is((public.join_view(current_setting('t.tok')) ->> 'monthly_rent')::bigint, 900000::bigint, 'it shows the agreed rent');
select is(public.join_view(current_setting('t.tok')) ->> 'house_rules', 'No guests after 10 pm.', 'and the house rules');
select is(public.join_view('x'), null, 'a malformed token shows nothing');

-- ---------- submit ----------
select throws_ok(format($$ select public.submit_joining(%L, 'Riya', '+919800000701', null, 'aadhaar', '2026-12-14', false) $$, current_setting('t.tok')),
  '22023', 'Please agree to the privacy notice and house rules', 'consent is required');
select set_config('t.slot', pg_temp.join(current_setting('t.tok'), '+919800000701')::text, true);
select matches(current_setting('t.slot')::jsonb ->> 'path', '^org/[0-9a-f-]{36}/ids/[0-9a-f-]{36}$', 'sending the form issues an upload slot');
select is(public.join_view(current_setting('t.tok')) ->> 'state', 'needs_id', 'then it waits for the ID');
select throws_ok(format($$ select pg_temp.join(%L, '+919800000702') $$, current_setting('t.tok')),
  '22023', 'This joining link was already used', 'one use only');
set local role postgres;
select is((select status from public.bed_status where bed_id = pg_temp.bed('A')), 'reserved', 'the bed shows Reserved');
select is((select next_tenant_name from public.bed_status where bed_id = pg_temp.bed('A')), 'Riya Sen', 'with their name');
select is((select count(*)::int from public.consents c join public.tenancies t on t.id = c.tenancy_id
           where t.org_id = current_setting('t.org')::uuid and c.rules_text = 'No guests after 10 pm.'), 1,
  'the consent keeps the rules they agreed to');

-- ---------- upload ----------
select pg_temp.as_anon();
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('ids', 'org/%s/ids/%s') $$, current_setting('t.org'), gen_random_uuid()),
  '42501', null, 'a file cannot go to a path that was not issued');
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('ids', %L) $$, current_setting('t.slot')::jsonb ->> 'path'),
  'the file goes to the issued path');
select lives_ok(format($$ select public.mark_id_uploaded(%L, %L) $$, current_setting('t.tok'), current_setting('t.slot')::jsonb ->> 'doc_id'),
  'the upload is confirmed');
select is(public.join_view(current_setting('t.tok')) ->> 'state', 'submitted', 'the application is with the owner');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('ids', %L || 'x') $$, current_setting('t.slot')::jsonb ->> 'path'),
  '42501', null, 'the slot cannot be reused for another file');
set local role postgres;

-- ---------- viewing ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select is((select count(*)::int from public.id_documents) + (select count(*)::int from storage.objects where bucket_id = 'ids'), 0,
  'a warden cannot see ID records or files');
select throws_ok(format($$ select public.log_id_view(%L) $$, current_setting('t.slot')::jsonb ->> 'doc_id'),
  '42501', null, 'a warden cannot open an ID');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select is((select count(*)::int from storage.objects where bucket_id = 'ids'), 0, 'the owner cannot fetch the file without logging the view');
select is(public.log_id_view((current_setting('t.slot')::jsonb ->> 'doc_id')::uuid), current_setting('t.slot')::jsonb ->> 'path', 'logging the view gives the path');
select is((select count(*)::int from storage.objects where bucket_id = 'ids'), 1, 'then the file can be signed');
set local role postgres;
select is((select count(*)::int from public.audit_log where org_id = current_setting('t.org')::uuid and action = 'id.viewed'), 1, 'the view is in the audit log');

-- ---------- ask again, approve ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.tenancy', (select tenancy_id::text from public.invites where bed_id = pg_temp.bed('A') and used_at is not null), true);
select public.request_id_reupload(current_setting('t.tenancy')::uuid, 'Photo is blurry');
set local role postgres;
select pg_temp.as_anon();
select is(public.join_view(current_setting('t.tok')) ->> 'reject_reason', 'Photo is blurry', 'the tenant sees why');
select set_config('t.slot2', public.id_upload_slot(current_setting('t.tok'), 'passport')::text, true);
insert into storage.objects (bucket_id, name) values ('ids', current_setting('t.slot2')::jsonb ->> 'path');
select public.mark_id_uploaded(current_setting('t.tok'), (current_setting('t.slot2')::jsonb ->> 'doc_id')::uuid);
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select lives_ok(format($$ select public.approve_tenancy(%L, 900000, 1000000) $$, current_setting('t.tenancy')), 'the owner approves');
select throws_ok(format($$ select public.approve_tenancy(%L, 900000, 0) $$, current_setting('t.tenancy')),
  '22023', 'This application was already decided', 'only once');
set local role postgres;
select results_eq(
  format($$ select t.status::text, (select status::text from public.bed_assignments where tenancy_id = t.id),
                   (select monthly_rent from public.tenancy_terms where tenancy_id = t.id),
                   (select sum(l.amount)::bigint from public.invoice_lines l where l.tenancy_id = t.id and l.kind = 'deposit')
            from public.tenancies t where t.id = %L $$, current_setting('t.tenancy')),
  $$ values ('active', 'active', 900000::bigint, 1000000::bigint) $$,
  'approval: tenancy and bed active, rent term and deposit bill');

-- ---------- cancel frees the bed ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.tok2', public.create_invite(pg_temp.bed('B'), public.today_ist() + 5), true);
select pg_temp.join(current_setting('t.tok2'), '+919800000703');
select public.cancel_application((select tenancy_id from public.invites where bed_id = pg_temp.bed('B') and used_at is not null));
set local role postgres;
select is((select status from public.bed_status where bed_id = pg_temp.bed('B')), 'vacant', 'cancelling an application frees the bed');

-- ---------- settlement ignores an unpaid deposit ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.set_move_out(current_setting('t.tenancy')::uuid, public.today_ist());
select public.settle_move_out(current_setting('t.tenancy')::uuid, '[]', 'none');
select is((select due from public.tenancy_balances where tenancy_id = current_setting('t.tenancy')::uuid), 0::bigint,
  'an unpaid deposit is cancelled at move-out, not owed');
set local role postgres;

-- ---------- isolation ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select is((select count(*)::int from public.invites) + (select count(*)::int from public.consents), 0, 'another PG sees nothing');
set local role postgres;

select * from finish();
rollback;
