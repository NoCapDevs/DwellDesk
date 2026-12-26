-- Bed joining link (1.7) and ID upload (1.8). Spec: docs/specs/2026-12-20-bed-joining-link/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(47);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner.a@j.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'owner.b@j.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e3', 'warden@j.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e4', 'riya@j.test',    now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e5', 'meera@j.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e6', 'kabir@j.test',   now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
$$;
create function pg_temp.join(p_token text, p_name text, p_phone text) returns jsonb language sql as $$
  select public.join_bed(p_token, p_name, p_phone, 'Infosys', 'Nagpur', 'Sunita', 'Mother', '+919700000001',
                         'aadhaar', '2026-12-14', true);
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2},{"name":"102","beds":2}]'::jsonb);
set local role postgres;
update public.properties set live_at = now() where id = current_setting('t.p1')::uuid;
update public.property_settings set billing_mode = 'calendar', house_rules = 'No guests after 10 pm.', lock_in_months = 6
where property_id = current_setting('t.p1')::uuid;
insert into public.standard_rents (org_id, property_id, beds_per_room, rent)
  values (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 2, 900000);
update public.profiles set full_name = 'Suresh Patil' where id = '00000000-0000-0000-0000-0000000000e3';
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000e3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000e3';
select set_config('t.bA', b.id::text, true) from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = '101' and b.label = 'A' and b.org_id = current_setting('t.org')::uuid;
select set_config('t.bB', b.id::text, true) from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = '101' and b.label = 'B' and b.org_id = current_setting('t.org')::uuid;
select set_config('t.bC', b.id::text, true) from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = '102' and b.label = 'A' and b.org_id = current_setting('t.org')::uuid;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select public.create_organization('Lotus Hostel');
set local role postgres;

-- ---------- a warden makes a link at the standard rent ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select throws_ok(format($$ select public.create_bed_link(%L, %L, 900000, 1800000) $$, current_setting('t.bA'), public.today_ist() - 1),
  '22023', 'Pick a moving-in date in the next 90 days', 'not in the past');
select throws_ok(format($$ select public.create_bed_link(%L, %L, 900000, 1800000, '{Jacuzzi}') $$, current_setting('t.bA'), public.today_ist()),
  '22023', 'Unknown amenity', 'only known amenities');
select set_config('t.tok', public.create_bed_link(current_setting('t.bA')::uuid, public.today_ist(), 900000, 1800000,
  '{AC,Wardrobe}', 'Riya Sen', '+919800000701'), true);
select is(length(current_setting('t.tok')), 43, 'a warden makes a joining link');
set local role postgres;
select results_eq(
  format($$ select needs_ok, standard_rent, expires_at <= now() + interval '48 hours' from public.invites where bed_id = %L and revoked_at is null $$, current_setting('t.bA')),
  $$ values (false, 900000::bigint, true) $$, 'standard rent needs no OK; the bed is held for 48 hours');
select is((select array_agg(amenity order by amenity) from public.room_amenities a join public.rooms r on r.id = a.room_id
           where r.name = '101' and r.org_id = current_setting('t.org')::uuid), '{AC,Wardrobe}'::text[], 'amenities are saved for the room');

-- ---------- terms first, for anyone with the link ----------
select pg_temp.as_anon();
select is(public.join_view(current_setting('t.tok')) ->> 'state', 'open', 'the link opens');
select results_eq(
  format($$ select (v ->> 'monthly_rent')::bigint, (v ->> 'deposit')::bigint, v ->> 'room', v ->> 'bed', (v ->> 'lock_in_months')::int,
                   v -> 'amenities', v ->> 'sent_by', v ->> 'name' from public.join_view(%L) v $$, current_setting('t.tok')),
  $$ values (900000::bigint, 1800000::bigint, '101', 'A', 6, '["AC", "Wardrobe"]'::jsonb, 'Suresh', 'Riya Sen') $$,
  'it shows the fixed terms, the room''s amenities and who sent it');
select is(public.join_view('x'), null, 'a malformed token shows nothing');
select throws_ok(format($$ select pg_temp.join(%L, 'Riya Sen', '+919800000701') $$, current_setting('t.tok')),
  '42501', null, 'joining needs an account');
set local role postgres;

-- ---------- join ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select throws_ok(format($$ select public.join_bed(%L, 'Riya', '+919800000701', '', '', 'Sunita', 'Mother', '+919700000001', 'aadhaar', '2026-12-14', false) $$, current_setting('t.tok')),
  '22023', 'Please agree to the house rules and privacy notice', 'consent is required');
select throws_ok(format($$ select public.join_bed(%L, 'Riya', '+919800000701', '', '', 'Sunita', 'Mother', '+919800000701', 'aadhaar', '2026-12-14', true) $$, current_setting('t.tok')),
  '22023', 'Use a family member''s number, not your own', 'the family contact is someone else');
select set_config('t.slot', pg_temp.join(current_setting('t.tok'), 'Riya Sen', '+919800000701')::text, true);
select matches(current_setting('t.slot')::jsonb ->> 'path', '^org/[0-9a-f-]{36}/ids/[0-9a-f-]{36}$', 'joining issues an upload slot');
select is(public.join_view(current_setting('t.tok')) ->> 'state', 'joined', 'the tenant sees they are in');
set local role postgres;
select set_config('t.t1', current_setting('t.slot')::jsonb ->> 'tenancy_id', true);
select results_eq(
  format($$ select t.status::text, (select status::text from public.bed_assignments where tenancy_id = t.id),
                   (select monthly_rent from public.tenancy_terms where tenancy_id = t.id),
                   (select sum(l.amount)::bigint from public.invoice_lines l where l.tenancy_id = t.id and l.kind = 'deposit'),
                   (select count(*)::int from public.rate_decisions where tenancy_id = t.id),
                   x.user_id::text, x.family_phone
            from public.tenancies t join public.tenants x on x.id = t.tenant_id where t.id = %L $$, current_setting('t.t1')),
  $$ values ('active', 'active', 900000::bigint, 1800000::bigint, 1, '00000000-0000-0000-0000-0000000000e4', '+919700000001') $$,
  'standard rent: active at once, rent term, deposit bill, waiting for the owner, linked to their account');
select is((select status from public.bed_status where bed_id = current_setting('t.bA')::uuid), 'occupied', 'the bed is taken');
select is((select count(*)::int from public.consents where tenancy_id = current_setting('t.t1')::uuid and rules_text = 'No guests after 10 pm.'), 1,
  'the consent keeps the rules they agreed to');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e5');
select throws_ok(format($$ select pg_temp.join(%L, 'Meera', '+919800000702') $$, current_setting('t.tok')),
  '22023', 'This joining link was already used', 'one use only');
select is(public.join_view(current_setting('t.tok')), '{"state": "used"}'::jsonb, 'someone else sees only that it was used');
set local role postgres;

-- ---------- upload ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('ids', 'org/%s/ids/%s') $$, current_setting('t.org'), gen_random_uuid()),
  '42501', null, 'a file cannot go to a path that was not issued');
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('ids', %L) $$, current_setting('t.slot')::jsonb ->> 'path'),
  'the file goes to the issued path');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e5');
select throws_ok(format($$ select public.mark_join_id_uploaded(%L) $$, current_setting('t.slot')::jsonb ->> 'doc_id'),
  'P0002', 'Upload not found', 'only the tenant confirms their own upload');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select lives_ok(format($$ select public.mark_join_id_uploaded(%L) $$, current_setting('t.slot')::jsonb ->> 'doc_id'), 'the upload is confirmed');
select throws_ok(format($$ select public.resend_join_id(%L, 'pan') $$, current_setting('t.tok')),
  '22023', 'Your PG already has your ID', 'no second ID once one arrived');
set local role postgres;
select is((select status::text from public.id_documents where id = (current_setting('t.slot')::jsonb ->> 'doc_id')::uuid), 'accepted',
  'no approval step: the ID is accepted on arrival');

-- ---------- viewing ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select is((select count(*)::int from public.id_documents) + (select count(*)::int from storage.objects where bucket_id = 'ids'), 0,
  'a warden cannot see ID records or files');
select throws_ok(format($$ select public.log_id_view(%L) $$, current_setting('t.slot')::jsonb ->> 'doc_id'),
  '42501', null, 'a warden cannot open an ID');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select is(public.log_id_view((current_setting('t.slot')::jsonb ->> 'doc_id')::uuid), current_setting('t.slot')::jsonb ->> 'path', 'the owner logs the view, then signs');
set local role postgres;

-- ---------- rate rule ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.create_bed_link(current_setting('t.bB')::uuid, public.today_ist() + 5, 800000, 0);
set local role postgres;
select is((select needs_ok from public.invites where bed_id = current_setting('t.bB')::uuid and revoked_at is null), false,
  'the owner''s own rent needs no OK');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select set_config('t.tok2', public.create_bed_link(current_setting('t.bB')::uuid, public.today_ist() + 5, 850000, 0), true);
set local role postgres;
select results_eq(
  format($$ select count(*)::int, bool_and(needs_ok) from public.invites where bed_id = %L and revoked_at is null $$, current_setting('t.bB')),
  $$ values (1, true) $$, 'a warden''s discount needs the owner; the new link replaced the old');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select throws_ok(format($$ select pg_temp.join(%L, 'Riya Sen', '+919800000701') $$, current_setting('t.tok2')),
  '23505', 'You already have a bed here. Talk to your PG.', 'one bed per person');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e5');
select set_config('t.t2', (pg_temp.join(current_setting('t.tok2'), 'Meera Nair', '+919800000702') ->> 'tenancy_id'), true);
set local role postgres;
select results_eq(
  format($$ select (select monthly_rent from public.tenancy_terms where tenancy_id = %1$L), r.offered_rent, r.status::text
            from public.rate_decisions r where r.tenancy_id = %1$L $$, current_setting('t.t2')),
  $$ values (900000::bigint, 850000::bigint, 'waiting') $$,
  'the tenant moves in; bills use the standard while the owner decides');
select is((select status from public.bed_status where bed_id = current_setting('t.bB')::uuid), 'reserved', 'a future move-in shows as joining');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select is((select count(*)::int from public.rate_decisions), 0, 'a warden does not see rent decisions');
select throws_ok(format($$ select public.decide_rate(%L, true) $$, (select id from public.rate_decisions limit 1)),
  'P0002', null, 'a warden cannot decide');
set local role postgres;
select set_config('t.r2', (select id::text from public.rate_decisions where tenancy_id = current_setting('t.t2')::uuid), true);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.decide_rate(current_setting('t.r2')::uuid, false);
select throws_ok(format($$ select public.decide_rate(%L, false) $$, current_setting('t.r2')), '22023', 'You already decided this', 'flagged once');
set local role postgres;
select results_eq(
  format($$ select r.status::text, (select array_agg(monthly_rent) from public.tenancy_terms where tenancy_id = r.tenancy_id)
            from public.rate_decisions r where r.id = %L $$, current_setting('t.r2')),
  $$ values ('flagged', '{900000}'::bigint[]) $$, 'flag: bills stay on the standard');

-- A standard rent waits too, and approving it changes no bill. A flagged person can be approved later.
select set_config('t.terms', (select jsonb_agg(to_jsonb(x)) from public.tenancy_terms x where tenancy_id = current_setting('t.t1')::uuid)::text, true);
select set_config('t.r1', (select id::text from public.rate_decisions where tenancy_id = current_setting('t.t1')::uuid), true);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.decide_rate(current_setting('t.r1')::uuid, false);
select public.decide_rate(current_setting('t.r1')::uuid, true);
select throws_ok(format($$ select public.decide_rate(%L, false) $$, current_setting('t.r1')), '22023', 'You already decided this', 'approved is final');
set local role postgres;
select is((select status::text from public.rate_decisions where id = current_setting('t.r1')::uuid), 'approved', 'flagged, then approved');
select is((select jsonb_agg(to_jsonb(x))::text from public.tenancy_terms x where tenancy_id = current_setting('t.t1')::uuid), current_setting('t.terms'), 'a standard rent: the bills'' rent is untouched');

-- Approve: nothing billed yet, so the offered rent applies from the start.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select set_config('t.tok3', public.create_bed_link(current_setting('t.bC')::uuid, public.today_ist() + 3, 950000, 0), true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e6');
select set_config('t.t3', (pg_temp.join(current_setting('t.tok3'), 'Kabir Rao', '+919800000703') ->> 'tenancy_id'), true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.decide_rate((select id from public.rate_decisions where tenancy_id = current_setting('t.t3')::uuid), true);
set local role postgres;
select results_eq(
  format($$ select effective_from, monthly_rent from public.tenancy_terms where tenancy_id = %L $$, current_setting('t.t3')),
  $$ values (public.today_ist() + 3, 950000::bigint) $$, 'approve: the warden''s rent applies from the first unbilled day');
select is((select count(*)::int from public.audit_log where org_id = current_setting('t.org')::uuid and action in ('rate.approved', 'rate.flagged')), 4,
  'decisions are in the audit log');

-- ---------- cancel before moving in ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok(format($$ select public.cancel_application(%L) $$, current_setting('t.t1')),
  '22023', 'Only a booking that hasn''t started can be cancelled', 'a stay that started cannot be cancelled');
select lives_ok(format($$ select public.cancel_application(%L) $$, current_setting('t.t2')), 'a booking before move-in can be cancelled');
set local role postgres;
select is((select status from public.bed_status where bed_id = current_setting('t.bB')::uuid), 'vacant', 'and the bed is free again');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok(format($$ select public.decide_rate(%L, true) $$, current_setting('t.r2')), '22023', 'This booking was cancelled', 'and can''t be approved any more');
set local role postgres;

-- ---------- isolation ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select is((select count(*)::int from public.invites) + (select count(*)::int from public.consents)
          + (select count(*)::int from public.rate_decisions), 0, 'another PG sees nothing');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e5');
select is((select count(*)::int from public.rate_decisions), 0, 'a tenant does not see rent decisions');
set local role postgres;

select * from finish();
rollback;
