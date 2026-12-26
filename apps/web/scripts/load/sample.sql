-- 500 sample PGs for the load test: 40 residents, an owner and a warden each. Safe to run again.
-- Everything of PG n carries n: resident 26 of PG 285 is "Rcg Xcif" (a = 0, b = 1 …: names have no digits)
-- and every amount is a multiple of 5000+n rupees, so a reply about the wrong PG shows. Spec: docs/specs/2026-12-26-wa-task-13-load-security/spec.md
begin;
create temp table pg on commit drop as
select n, 'Load test ' || lpad(n::text, 3, '0') as name, (5000 + n) * 100 as rent,
  ('10ad0000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid as org,
  ('10ad0001-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid as id,
  ('10ad0002-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid as owner,
  ('10ad0003-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid as warden
from generate_series(1, 500) n
where not exists (select 1 from public.organizations where name = 'Load test 001');

insert into auth.users (id, email, email_confirmed_at, aud, role, confirmation_token, recovery_token,
  email_change_token_new, email_change_token_current, email_change, phone_change, phone_change_token, reauthentication_token)
select u.id, u.email, now(), 'authenticated', 'authenticated', '', '', '', '', '', '', '', ''
from pg, lateral (values (pg.owner, 'owner' || n || '@load.test'), (pg.warden, 'warden' || n || '@load.test')) u(id, email);
insert into public.organizations (id, name, created_by) select org, name, owner from pg;
insert into public.memberships (org_id, user_id, role, welcomed_at) select org, owner, 'owner', now() from pg;
insert into public.memberships (org_id, user_id, role, added_by, welcomed_at) select org, warden, 'warden', owner, now() from pg;
insert into public.properties (id, org_id, name, city, pg_type, setup_step, live_at) select id, org, name, 'Pune', 'boys', 5, now() from pg;
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, pg.id from pg join public.memberships m on m.org_id = pg.org and m.role = 'warden';
insert into public.property_settings (property_id, org_id) select id, org from pg on conflict (property_id) do nothing;

insert into public.floors (org_id, property_id, name, sort) select org, id, 'Floor ' || f, f from pg, generate_series(1, 2) f;
insert into public.rooms (org_id, property_id, floor_id, name, sort)
  select f.org_id, f.property_id, f.id, (f.sort * 100 + r)::text, r from pg join public.floors f on f.property_id = pg.id, generate_series(1, 11) r;
insert into public.beds (org_id, property_id, room_id, label)
  select r.org_id, r.property_id, r.id, l from pg join public.rooms r on r.property_id = pg.id, unnest(array['A', 'B']) l;

-- 44 beds, 40 residents.
create temp table person on commit drop as
select pg.*, b.i, b.bed, 'R' || translate(lpad(b.i::text, 2, '0'), '0123456789', 'abcdefghij')
    || ' X' || translate(lpad(pg.n::text, 3, '0'), '0123456789', 'abcdefghij') as resident, gen_random_uuid() as tenant, gen_random_uuid() as stay, gen_random_uuid() as invoice
from pg join (
  select b.property_id, b.id as bed, row_number() over (partition by b.property_id order by r.name, b.label) as i
  from public.beds b join public.rooms r on r.id = b.room_id) b on b.property_id = pg.id
where b.i <= 40;
insert into public.tenants (id, org_id, full_name, phone, created_by)
  select tenant, org, resident, '+9180' || lpad((n * 100 + i)::text, 8, '0'), owner from person;
insert into public.tenancies (id, org_id, property_id, tenant_id, join_date, created_by) select stay, org, id, tenant, date '2026-11-01', owner from person;
insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date) select org, id, bed, stay, date '2026-11-01' from person;
insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by) select org, stay, date '2026-11-01', rent, '[]', owner from person;
-- Half owe this month's rent; two paid the warden cash; two have an open complaint.
insert into public.invoices (id, org_id, property_id, tenancy_id, kind, period_from, period_to, due_date, created_by)
  select invoice, org, id, stay, 'rent', date_trunc('month', public.today_ist())::date, (date_trunc('month', public.today_ist()) + interval '1 month - 1 day')::date,
    public.today_ist() + 1, owner from person where i <= 20;
insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, created_by)
  select org, invoice, stay, 'rent', 'Rent', date_trunc('month', public.today_ist())::date, (date_trunc('month', public.today_ist()) + interval '1 month - 1 day')::date, rent, owner
  from person where i <= 20;
insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, status, recorded_by, recorded_role)
  select org, id, stay, rent, 'cash', public.today_ist(), 'pending', warden, 'warden' from person where i in (21, 22);
insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
  select org, id, stay, 'wifi', 'Wifi ' || resident, 'tenant' from person where i in (23, 24);

insert into public.wa_identities (user_id, wa_id, linked_at, consent_at, active_property_id)
  select u.id, u.wa, now(), now(), pg.id
  from pg, lateral (values (pg.owner, '9170' || lpad(n::text, 8, '0')), (pg.warden, '9171' || lpad(n::text, 8, '0'))) u(id, wa);
insert into public.wa_pg_access (org_id, property_id, role, user_id)
  select org, pg.id, r.role::public.membership_role, r.who from pg, lateral (values ('owner', owner), ('warden', warden)) r(role, who)
  on conflict do nothing;
insert into public.wa_residents (tenant_id, org_id, agreed_at, notice_version) select tenant, org, now(), '2026-12-26' from person;
update public.property_settings set whatsapp_assistant = true, whatsapp_actions = true, whatsapp_messages = true
  where property_id in (select id from pg);
commit;
analyze;
select count(*) || ' sample PGs, ' || pg_size_pretty(pg_database_size(current_database())) from public.properties where name like 'Load test %';
