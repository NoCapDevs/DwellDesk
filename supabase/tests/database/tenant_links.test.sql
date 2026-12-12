-- Tenant links (1.15) and reminders (1.14): a token shows only its own tenancy, revoked or
-- wrong tokens show nothing, anon reads no tables, tenant payments wait for the owner.
-- Spec: docs/specs/2026-12-13-tenant-page/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'owner.a@l.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d2', 'owner.b@l.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d3', 'warden@l.test',  now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
$$;
create function pg_temp.bed(p_room text, p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = p_room and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;

-- ---------- fixtures ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
select set_config('t.t1', public.add_tenant(pg_temp.bed('101', 'A'), 'Asha Rao', '+919800000301', null, '2026-11-01', 900000)::text, true);
select set_config('t.t2', public.add_tenant(pg_temp.bed('101', 'B'), 'Bina Shah', '+919800000302', null, '2026-11-01', 800000)::text, true);
select public.create_rent_invoice(current_setting('t.t1')::uuid, '2026-12-01', '2026-12-31', '2026-12-05',
  '[{"kind":"rent","description":"Rent","from":"2026-12-01","to":"2026-12-31","amount":900000}]'::jsonb);

select set_config('t.tok1', public.tenant_link_token(current_setting('t.t1')::uuid), true);
select set_config('t.tok2', public.tenant_link_token(current_setting('t.t2')::uuid), true);
select ok(current_setting('t.tok1') ~ '^[A-Za-z0-9_-]{43}$', 'token is 43 url-safe characters (256 bits)');
select is(public.tenant_link_token(current_setting('t.t1')::uuid), current_setting('t.tok1'), 'the same link every time');
select isnt(current_setting('t.tok1'), current_setting('t.tok2'), 'each tenant gets their own link');
select lives_ok(format($$ select public.note_reminders(array[%L]::uuid[]) $$, current_setting('t.t1')), 'owner notes a reminder');
set local role postgres;
select is((select count(*)::int from public.audit_log where action = 'reminder.prepared' and org_id = current_setting('t.org')::uuid), 1,
  'reminder is in the audit log');
select is((select count(*)::int from public.tenant_links where token_hash = convert_to(current_setting('t.tok1'), 'UTF8')), 0,
  'the raw token is not stored');

insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000d3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000d3';

-- ---------- tenant (anon) ----------
select pg_temp.as_anon();
select is(public.tenant_view(current_setting('t.tok1')) ->> 'tenant_name', 'Asha Rao', 'the link shows its tenant');
select is((public.tenant_view(current_setting('t.tok1')) ->> 'due')::bigint, 900000::bigint, 'and what they owe');
select is(public.tenant_view(current_setting('t.tok1')) ->> 'place', 'Room 101 · A', 'and their bed');
select is(jsonb_array_length(public.tenant_view(current_setting('t.tok1')) -> 'bills'), 1, 'and their bills');
select is((public.tenant_view(current_setting('t.tok2')) ->> 'due')::bigint, 0::bigint, 'another link shows the other tenant only');
select is(public.tenant_view(repeat('A', 43)), null, 'a wrong token shows nothing');
select is(public.tenant_view('short'), null, 'a malformed token shows nothing');
select throws_ok('select count(*) from public.tenancies', '42501', null, 'anon cannot read tables');
select throws_ok('select count(*) from public.org_secrets', '42501', null, 'anon cannot read link keys');

select set_config('t.sub', public.tenant_submit_payment(current_setting('t.tok1'), 900000, '5123 4567 8901', public.today_ist())::text, true);
select ok(current_setting('t.sub') <> '', 'tenant sends a UPI reference');
select is((public.tenant_view(current_setting('t.tok1')) ->> 'due')::bigint, 900000::bigint, 'it does not count yet');
select throws_ok(
  format($$ select public.tenant_submit_payment(%L, 900000, '512345678901', public.today_ist()) $$, current_setting('t.tok2')),
  '23505', 'This UPI reference number is already recorded', 'the same reference twice is refused');
set local role postgres;

-- ---------- owner confirms; warden can't see links ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.decide_payment(current_setting('t.sub')::uuid, true);
set local role postgres;
select pg_temp.as_anon();
select is((public.tenant_view(current_setting('t.tok1')) ->> 'due')::bigint, 0::bigint, 'counts once the owner confirms');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select is((select count(*)::int from public.tenant_links), 0, 'warden sees no tenant links');
select throws_ok(format($$ select public.tenant_link_token(%L) $$, current_setting('t.t1')), '42501', null,
  'warden cannot get a tenant link');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select throws_ok(format($$ select public.tenant_link_token(%L) $$, current_setting('t.t1')), '42501', null,
  'another PG cannot get the link');
set local role postgres;

-- ---------- revoke ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.revoke_tenant_link(current_setting('t.t1')::uuid);
select isnt(public.tenant_link_token(current_setting('t.t1')::uuid), current_setting('t.tok1'), 'a new link after revoking');
set local role postgres;
select pg_temp.as_anon();
select is(public.tenant_view(current_setting('t.tok1')), null, 'the old link stops working');
set local role postgres;

select * from finish();
rollback;
