-- Existing residents' week (roadmap 1.6): the link, claims, checking, lock.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(49);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'own@example.com',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'ward@example.com',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'res1@example.com',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a4', 'res2@example.com',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a5', 'other@example.com', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

-- An owner sets up a PG (2 floors × 2 rooms × 2 beds) and adds a warden.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select set_config('t.p', public.create_owner_account('Asha', 'Sunrise', 'Wakad, Pune')::text, true);
select set_config('t.org', (select org_id::text from public.properties where id = current_setting('t.p')::uuid), true);
select public.save_pg_details(current_setting('t.org')::uuid, current_setting('t.p')::uuid, 'Sunrise', 'Wakad, Pune', 'boys', 'sun@okaxis');
select public.setup_layout(current_setting('t.p')::uuid, '[{"rooms": 2, "beds": 2}, {"rooms": 2, "beds": 2}]');
select public.set_standard_rents(current_setting('t.p')::uuid, '[{"beds": 2, "rent": 900000}]');
select public.invite_staff_email(current_setting('t.org')::uuid, 'ward@example.com', array[current_setting('t.p')::uuid], 'Ravi');
select public.go_live(current_setting('t.p')::uuid);
select set_config('t.tok', public.residents_link_token(current_setting('t.p')::uuid), true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select public.accept_staff_invites();
set local role postgres;
select set_config('t.' || r.name || b.label, b.id::text, true)
from public.beds b join public.rooms r on r.id = b.room_id
where r.property_id = current_setting('t.p')::uuid and r.name in ('G01', 'G02');

select ok(exists (select 1 from public.residents_links where property_id = current_setting('t.p')::uuid
                  and closes_at > now() + interval '9 days'), 'going live opens a 10-day residents'' link');
select ok(current_setting('t.tok') ~ '^[A-Za-z0-9_-]{43}$', 'the token is link-shaped');

-- The landing page works signed out.
set local role anon;
select is(public.residents_link_view(current_setting('t.tok')) ->> 'state', 'open', 'anyone with the link sees it open');
select is(jsonb_array_length(public.residents_link_view(current_setting('t.tok')) -> 'floors'), 2, 'with this PG''s floors');
select is(public.residents_link_view('x' || repeat('a', 42)), null, 'a made-up token shows nothing');
select throws_ok(format($$ select public.submit_residents_claim(%L, %L, 'Neha', '+919811111111', null, null,
  'Mum', 'Mother', '+919822222222', 'aadhaar', '2026-12-14', true) $$, current_setting('t.tok'), current_setting('t.G01A')::uuid),
  '42501', null, 'a claim needs a signed-in resident');
set local role postgres;

-- Resident 1 claims G01-A.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select throws_ok(format($$ select public.submit_residents_claim(%L, %L, 'Neha', '+919811111111', null, null,
  'Mum', 'Mother', '+919811111111', 'aadhaar', '2026-12-14', true) $$, current_setting('t.tok'), current_setting('t.G01A')::uuid),
  '22023', 'Use a family member''s number, not your own', 'the family number isn''t their own');
select throws_ok(format($$ select public.submit_residents_claim(%L, %L, 'Neha', '+919811111111', null, null,
  'Mum', 'Mother', '+919822222222', 'aadhaar', '2026-12-14', false) $$, current_setting('t.tok'), current_setting('t.G01A')::uuid),
  '22023', null, 'needs consent');
select set_config('t.slot', public.submit_residents_claim(current_setting('t.tok'), current_setting('t.G01A')::uuid,
  'Neha Joshi', '+919811111111', 'Infosys', 'Nagpur', 'Sunita Joshi', 'Mother', '+919822222222',
  'aadhaar', '2026-12-14', true, true)::text, true);
select is(public.residents_link_view(current_setting('t.tok')) -> 'mine' ->> 'status', 'waiting', 'they see their claim waiting');
select throws_ok(format($$ select public.submit_residents_claim(%L, %L, 'Neha', '+919811111111', null, null,
  'Mum', 'Mother', '+919822222222', 'aadhaar', '2026-12-14', true) $$, current_setting('t.tok'), current_setting('t.G02A')::uuid),
  '23505', 'You''ve already sent your details', 'one claim per person');
select is((select count(*)::int from public.resident_claims), 0, 'a resident can''t read claims directly');
set local role postgres;
select ok((select email = 'res1@example.com' and source = 'resident' from public.resident_claims
           where bed_id = current_setting('t.G01A')::uuid), 'the claim keeps their sign-in email');
select ok(exists (select 1 from public.id_documents where claim_id is not null and tenancy_id is null
                  and status = 'awaiting_file'), 'an ID slot is issued for the claim');

-- Resident 2 tries the same bed.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select is((select (b ->> 'taken')::boolean from jsonb_array_elements(
            public.residents_link_view(current_setting('t.tok')) -> 'floors' -> 0 -> 'rooms' -> 0 -> 'beds') b
           where b ->> 'label' = 'A'), true, 'a claimed bed shows as taken');
select throws_ok(format($$ select public.submit_residents_claim(%L, %L, 'Kiran', '+919833333333', null, null,
  'Dad', 'Father', '+919844444444', 'pan', '2026-12-14', true) $$, current_setting('t.tok'), current_setting('t.G01A')::uuid),
  '23505', null, 'two claims on one bed are blocked');
select lives_ok(format($$ select public.submit_residents_claim(%L, %L, 'Kiran', '+919833333333', null, null,
  'Dad', 'Father', '+919844444444', 'pan', '2026-12-14', true) $$, current_setting('t.tok'), current_setting('t.G01B')::uuid),
  'they claim their own bed');
set local role postgres;

-- The warden checks.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select set_config('t.c1', (select id::text from public.resident_claims where bed_id = current_setting('t.G01A')::uuid), true);
select set_config('t.c2', (select id::text from public.resident_claims where bed_id = current_setting('t.G01B')::uuid), true);
select is((select count(*)::int from public.resident_claims), 2, 'the warden sees both claims');
select is((select count(*)::int from public.id_documents), 0, 'but never the ID documents');
select throws_ok(format($$ select public.confirm_claim(%L, 950050, 0, false) $$, current_setting('t.c1')),
  '22023', null, 'rent is whole rupees');
select lives_ok(format($$ select public.confirm_claim(%L, 900000, 1800000, true) $$, current_setting('t.c1')),
  'the warden confirms with rent and deposit');
select lives_ok(format($$ select public.reject_claim(%L) $$, current_setting('t.c2')), 'and marks one not living here');
select lives_ok(format($$ select public.add_resident_claim(%L, 'Arjun Rao', '+919855555555', 950000, 0, false) $$,
  current_setting('t.G02A')::uuid), 'adds someone who won''t fill the form');
select lives_ok(format($$ select public.mark_bed_empty(%L, true) $$, current_setting('t.G02B')::uuid), 'marks a bed empty');
select throws_ok(format($$ select public.mark_bed_empty(%L, true) $$, current_setting('t.G01A')::uuid),
  '22023', 'Someone has claimed this bed', 'a claimed bed can''t be marked empty');
select throws_ok(format($$ select public.lock_residents(%L) $$, current_setting('t.p')), '42501', null,
  'only the owner locks');
set local role postgres;

-- A rejected claim's ID is due for deletion; reopening sends a confirmed one back to waiting.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.id_deletion_due(current_setting('t.p')::uuid)), 1,
  'the rejected claim''s ID is due for deletion');
select set_config('t.f2', (select storage_path from public.id_documents where claim_id = current_setting('t.c2')::uuid), true);
select is(public.id_delete_allowed(current_setting('t.f2')), false, 'its file stays until the owner starts the deletion');
select is((select count(*)::int from public.begin_id_deletion(current_setting('t.p')::uuid)), 1, 'starting it stamps that ID');
select is(public.id_delete_allowed(current_setting('t.f2')), true, 'then the owner can remove the file');
select is((select count(*)::int from public.id_documents where public.id_delete_allowed(storage_path)), 1, 'and only that one');
set local role postgres;
update public.resident_claims set status = 'waiting' where id = current_setting('t.c2')::uuid;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is(public.id_delete_allowed(current_setting('t.f2')), false, 'but never of someone who still waits');
set local role postgres;
update public.resident_claims set status = 'rejected' where id = current_setting('t.c2')::uuid;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select is(public.id_delete_allowed(current_setting('t.f2')), false, 'a warden can''t remove it');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select is(public.id_delete_allowed(current_setting('t.f2')), false, 'nor can another account');
select throws_ok('select * from public.id_documents_due', '42501', null, 'nobody reads the view behind it');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.reopen_claim(current_setting('t.c1')::uuid);
select throws_ok(format($$ select public.lock_residents(%L) $$, current_setting('t.p')), '22023',
  'Check the 1 waiting first', 'can''t lock while anything waits');
select public.confirm_claim(current_setting('t.c1')::uuid, 900000, 1800000, true);

-- Another account sees nothing and can do nothing.
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select public.create_owner_account('Other', 'Lotus', 'Baner, Pune');
select is((select count(*)::int from public.resident_claims), 0, 'another account can''t read the claims');
select throws_ok(format($$ select public.confirm_claim(%L, 900000, 0, true) $$, current_setting('t.c1')), '42501', null,
  'or confirm them');
select throws_ok(format($$ select public.residents_link_token(%L) $$, current_setting('t.p')), '42501', null,
  'or get the link');
set local role postgres;

-- Lock.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is(public.lock_residents(current_setting('t.p')::uuid), 2, 'locking makes two residents');
set local role postgres;
select is((select string_agg(x.phone, ',') from public.wa_residents r join public.tenants x on x.id = r.tenant_id
           where x.org_id = current_setting('t.org')::uuid and r.stopped_at is null),
  '+919811111111', 'WhatsApp messages only for the one who ticked the box');
select is((select r.notice_version from public.wa_residents r where r.org_id = current_setting('t.org')::uuid), '2026-12-14',
  'with the wording they saw');
select is((select r.agreed_at from public.wa_residents r where r.org_id = current_setting('t.org')::uuid),
  (select created_at from public.resident_claims where id = current_setting('t.c1')::uuid), 'from when they agreed');
select is((select count(*)::int from public.tenancies where property_id = current_setting('t.p')::uuid and status = 'active'),
  2, 'two active tenancies');
select is((select tn.user_id from public.tenants tn where tn.phone = '+919811111111' and tn.org_id = current_setting('t.org')::uuid),
  '00000000-0000-0000-0000-0000000000a3'::uuid, 'the resident''s account is linked');
select is((select sum(l.amount)::bigint from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
           where i.property_id = current_setting('t.p')::uuid and i.kind = 'opening'),
  950000::bigint, 'only the unpaid one gets this month''s rent as an opening bill');
select is((select sum(amount)::bigint from public.deposit_ledger where property_id = current_setting('t.p')::uuid),
  1800000::bigint, 'the deposit held is recorded');
select is((select count(*)::int from public.tenancies t where t.property_id = current_setting('t.p')::uuid
           and t.bill_from = (date_trunc('month', public.today_ist()) + interval '1 month')::date),
  2, 'bills start next month');
select ok(exists (select 1 from public.id_documents d join public.resident_claims c on c.id = d.claim_id
                  where c.id = current_setting('t.c1')::uuid and d.tenancy_id = c.tenancy_id),
  'the ID moves to the tenancy');
select is(public.residents_link_view(current_setting('t.tok')) ->> 'state', 'locked', 'the link closes');

select * from finish();
rollback;
