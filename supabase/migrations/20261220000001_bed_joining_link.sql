-- Bed joining link, redone (roadmap 1.7). Spec: docs/specs/2026-12-20-bed-joining-link/spec.md
-- Terms are fixed by staff and shown first; the tenant signs in; standard rent needs no approval;
-- a warden's different rent goes to the owner (Approve rate / Flag) while bills use the standard.

-- ---------------------------------------------------------------------------
-- What a tenant tells us (also copied from the residents' week).
-- ---------------------------------------------------------------------------
alter table public.tenants
  add column work            text check (work is null or length(btrim(work)) between 1 and 120),
  add column home_town       text check (home_town is null or length(btrim(home_town)) between 1 and 80),
  add column family_name     text check (family_name is null or length(btrim(family_name)) between 1 and 120),
  add column family_relation text check (family_relation is null or family_relation in
    ('Father', 'Mother', 'Guardian', 'Sibling', 'Spouse', 'Other')),
  add column family_phone    text check (family_phone is null or family_phone ~ '^\+91[6-9][0-9]{9}$');

-- ---------------------------------------------------------------------------
-- Links: who it is for, and whether the rent needs the owner's OK.
-- ---------------------------------------------------------------------------
alter table public.invites
  add column full_name      text check (full_name is null or length(btrim(full_name)) between 1 and 120),
  add column phone          text check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$'),
  add column standard_rent  bigint check (standard_rent is null or (standard_rent > 0 and standard_rent % 100 = 0)),
  add column needs_ok       boolean not null default false;

create type public.rate_status as enum ('waiting', 'approved', 'flagged');

create table public.rate_decisions (
  id             uuid primary key default public.uuid_v7(),
  org_id         uuid not null,
  property_id    uuid not null,
  tenancy_id     uuid not null unique,
  invite_id      uuid not null references public.invites (id),
  standard_rent  bigint check (standard_rent is null or (standard_rent > 0 and standard_rent % 100 = 0)),
  offered_rent   bigint not null check (offered_rent > 0 and offered_rent % 100 = 0),
  asked_by       uuid not null references auth.users (id),
  status         public.rate_status not null default 'waiting',
  decided_by     uuid references auth.users (id),
  decided_at     timestamptz,
  created_at     timestamptz not null default now(),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id),
  check ((status = 'waiting') = (decided_at is null))
);
create index rate_decisions_org_property_idx on public.rate_decisions (org_id, property_id);

alter table public.rate_decisions enable row level security;
alter table public.rate_decisions force row level security;
-- Rule 2: rent decisions are the owner's; wardens don't read them.
create policy rate_decisions_select on public.rate_decisions for select to authenticated
  using (public.auth_is_owner(org_id));
revoke all on public.rate_decisions from anon, authenticated;
grant select on public.rate_decisions to authenticated;

-- ---------------------------------------------------------------------------
-- Staff: create a joining link for an empty bed.
-- ---------------------------------------------------------------------------
create or replace function public.standard_rent_for_bed(p_bed_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select s.rent from public.beds b
  join public.standard_rents s on s.property_id = b.property_id
   and s.beds_per_room = (select count(*) from public.beds x where x.room_id = b.room_id)
  where b.id = p_bed_id;
$$;

drop function public.create_invite(uuid, date, bigint, bigint);

create or replace function public.create_bed_link(
  p_bed_id uuid,
  p_join_date date,
  p_monthly_rent bigint,
  p_deposit bigint,
  p_amenities text[] default '{}',
  p_full_name text default null,
  p_phone text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bed public.beds;
  v_role text;
  v_std bigint;
  v_name text := nullif(btrim(coalesce(p_full_name, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_token text;
  v_id uuid;
begin
  select * into v_bed from public.beds where id = p_bed_id;
  if v_bed.id is null or v_bed.property_id not in (select public.auth_property_ids(v_bed.org_id)) then
    raise exception 'Bed not found' using errcode = 'P0002';
  end if;
  if (select live_at from public.properties where id = v_bed.property_id) is null then
    raise exception 'This PG is not live yet' using errcode = '22023';
  end if;
  v_role := case when public.auth_is_owner(v_bed.org_id) then 'owner' else 'warden' end;
  if v_bed.blocked then
    raise exception 'This bed is blocked' using errcode = '22023';
  end if;
  if p_join_date is null or p_join_date < public.today_ist() or p_join_date > public.today_ist() + 90 then
    raise exception 'Pick a moving-in date in the next 90 days' using errcode = '22023';
  end if;
  perform public.assert_rent(p_monthly_rent, '[]'::jsonb);
  if p_deposit is null or p_deposit < 0 or p_deposit % 100 <> 0 then
    raise exception 'Enter the deposit in whole rupees, 0 if none' using errcode = '22023';
  end if;
  if v_name is not null and length(v_name) > 120 then
    raise exception 'The name is too long' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_amenities, '{}')) a
             where a not in ('AC', 'Attached bathroom', 'Balcony', 'Wardrobe', 'Study table', 'Geyser', 'Window')) then
    raise exception 'Unknown amenity' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.bed_assignments a
    where a.bed_id = v_bed.id and a.status <> 'cancelled'
      and a.period && daterange(p_join_date, null, '[)')
  ) then
    raise exception 'This bed is not free from that date' using errcode = '23P01';
  end if;
  if exists (
    select 1 from public.resident_claims c join public.residents_links l on l.id = c.link_id
    where c.bed_id = v_bed.id and c.status in ('waiting', 'confirmed') and l.locked_at is null
  ) then
    raise exception 'Someone already living here claimed this bed on the residents'' link' using errcode = '22023';
  end if;

  -- Amenities are picked once and kept for the room.
  delete from public.room_amenities where room_id = v_bed.room_id;
  insert into public.room_amenities (org_id, property_id, room_id, amenity)
  select distinct v_bed.org_id, v_bed.property_id, v_bed.room_id, a from unnest(coalesce(p_amenities, '{}')) a;

  v_std := public.standard_rent_for_bed(v_bed.id);

  -- One open link per bed: a new link replaces the old one.
  update public.invites set revoked_at = now()
  where bed_id = v_bed.id and used_at is null and revoked_at is null;

  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.invites (org_id, property_id, bed_id, join_date, monthly_rent, deposit, token_hash,
                              created_by, created_role, expires_at, full_name, phone, standard_rent, needs_ok)
  values (v_bed.org_id, v_bed.property_id, v_bed.id, p_join_date, p_monthly_rent, p_deposit,
          extensions.digest(v_token, 'sha256'), auth.uid(), v_role, now() + interval '48 hours',
          v_name, v_phone, v_std,
          v_role = 'warden' and (v_std is null or v_std <> p_monthly_rent))
  returning id into v_id;
  perform public.write_audit(v_bed.org_id, 'invite.created', 'invites', v_id);
  return v_token;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tenant: the terms (anyone with the link), then join (signed in).
-- ---------------------------------------------------------------------------
create or replace function public.join_view(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.invites := public.invite_for_token(p_token);
  t public.tenancies;
  tn public.tenants;
  d public.id_documents;
  b record;
  s public.property_settings;
begin
  if v.id is null or v.monthly_rent is null then
    return null;
  end if;
  if v.tenancy_id is not null then
    select * into t from public.tenancies where id = v.tenancy_id;
    select * into tn from public.tenants where id = t.tenant_id;
    if tn.user_id is distinct from auth.uid() or auth.uid() is null then
      return jsonb_build_object('state', 'used');
    end if;
    select * into d from public.id_documents where tenancy_id = t.id and status <> 'replaced'
    order by created_at desc limit 1;
  end if;
  select r.id as room_id, r.name as room, x.label,
         (select count(*) from public.beds y where y.room_id = r.id) as beds_in_room
    into b
  from public.beds x join public.rooms r on r.id = x.room_id where x.id = v.bed_id;
  select * into s from public.property_settings where property_id = v.property_id;
  return jsonb_build_object(
    'state', case when t.id is null then 'open' else 'joined' end,
    'pg_name', (select name from public.properties where id = v.property_id),
    'area', (select area from public.properties where id = v.property_id),
    'city', (select city from public.properties where id = v.property_id),
    'room', b.room,
    'bed', b.label,
    'beds_in_room', b.beds_in_room,
    'join_date', v.join_date,
    'monthly_rent', v.monthly_rent,
    'deposit', v.deposit,
    'notice_days', s.notice_days,
    'lock_in_months', s.lock_in_months,
    'house_rules', s.house_rules,
    'amenities', coalesce((select jsonb_agg(a.amenity order by a.amenity) from public.room_amenities a
                           where a.room_id = b.room_id), '[]'::jsonb),
    'sent_by', (select split_part(coalesce(p.full_name, ''), ' ', 1) from public.profiles p where p.id = v.created_by),
    'name', coalesce(tn.full_name, v.full_name),
    'phone', v.phone,
    'id_missing', t.id is not null and (d.id is null or d.status = 'awaiting_file')
  );
end;
$$;

create or replace function public.join_bed(
  p_token text,
  p_full_name text,
  p_phone text,
  p_work text,
  p_home_town text,
  p_family_name text,
  p_family_relation text,
  p_family_phone text,
  p_doc_type public.id_doc_type,
  p_notice_version text,
  p_accepted boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.invites;
  v_user uuid := auth.uid();
  v_name text := btrim(coalesce(p_full_name, ''));
  v_tenant uuid;
  v_tenancy uuid;
  v_invoice uuid;
  v_doc uuid := public.uuid_v7();
  v_path text;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into v from public.invites
  where id = (public.invite_for_token(p_token)).id for update;
  if v.id is null or v.monthly_rent is null then
    raise exception 'This joining link has expired. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  if v.used_at is not null then
    raise exception 'This joining link was already used' using errcode = '22023';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'Enter your full name' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_family_name, ''))) not between 1 and 120
     or p_family_phone is null or p_family_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Add a family contact we can call' using errcode = '22023';
  end if;
  if p_family_phone = p_phone then
    raise exception 'Use a family member''s number, not your own' using errcode = '22023';
  end if;
  if p_family_relation is null or p_family_relation not in ('Father', 'Mother', 'Guardian', 'Sibling', 'Spouse', 'Other') then
    raise exception 'Pick how they are related to you' using errcode = '22023';
  end if;
  if p_doc_type is null then
    raise exception 'Pick your ID type' using errcode = '22023';
  end if;
  if p_accepted is not true or p_notice_version is null then
    raise exception 'Please agree to the house rules and privacy notice' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.tenancies t join public.tenants x on x.id = t.tenant_id
    where t.org_id = v.org_id and (x.user_id = v_user or x.phone = p_phone) and t.status <> 'cancelled'
      and (t.move_out_date is null or t.move_out_date >= v.join_date)
  ) then
    raise exception 'You already have a bed here. Talk to your PG.' using errcode = '23505';
  end if;

  insert into public.tenants (org_id, full_name, phone, email, created_by, user_id, work, home_town,
                              family_name, family_relation, family_phone)
  values (v.org_id, v_name, p_phone, (select lower(email) from auth.users where id = v_user), v.created_by, v_user,
          nullif(btrim(coalesce(p_work, '')), ''), nullif(btrim(coalesce(p_home_town, '')), ''),
          btrim(p_family_name), p_family_relation, p_family_phone)
  on conflict (org_id, phone) do update
    set full_name = excluded.full_name, user_id = excluded.user_id, work = excluded.work,
        home_town = excluded.home_town, family_name = excluded.family_name,
        family_relation = excluded.family_relation, family_phone = excluded.family_phone,
        email = coalesce(excluded.email, public.tenants.email)
  returning id into v_tenant;

  insert into public.tenancies (org_id, property_id, tenant_id, status, join_date, created_by)
  values (v.org_id, v.property_id, v_tenant, 'active', v.join_date, v.created_by)
  returning id into v_tenancy;
  begin
    insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date, status)
    values (v.org_id, v.property_id, v.bed_id, v_tenancy, v.join_date, 'active');
  exception when exclusion_violation then
    raise exception 'Sorry, this bed was just taken. Ask your PG for a new link.' using errcode = '23P01';
  end;

  -- Rate rule: until the owner decides, bills use the standard rent.
  insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by)
  values (v.org_id, v_tenancy, v.join_date,
          case when v.needs_ok then coalesce(v.standard_rent, v.monthly_rent) else v.monthly_rent end,
          '[]'::jsonb, v.created_by);
  if v.needs_ok then
    insert into public.rate_decisions (org_id, property_id, tenancy_id, invite_id, standard_rent, offered_rent, asked_by)
    values (v.org_id, v.property_id, v_tenancy, v.id, v.standard_rent, v.monthly_rent, v.created_by);
  end if;

  if v.deposit > 0 then
    insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
    values (v.org_id, v.property_id, v_tenancy, 'deposit', v.join_date, v.created_by)
    returning id into v_invoice;
    insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
    values (v.org_id, v_invoice, v_tenancy, 'deposit', 'Security deposit', v.deposit, v.created_by);
  end if;

  insert into public.consents (org_id, tenancy_id, notice_version, rules_text)
  values (v.org_id, v_tenancy, p_notice_version,
          (select house_rules from public.property_settings where property_id = v.property_id));

  v_path := 'org/' || v.org_id || '/ids/' || v_doc;
  insert into public.id_documents (id, org_id, tenancy_id, doc_type, storage_path)
  values (v_doc, v.org_id, v_tenancy, p_doc_type, v_path);

  update public.invites set used_at = now(), tenancy_id = v_tenancy where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.joined', 'tenancies', v_tenancy);
  return jsonb_build_object('doc_id', v_doc, 'path', v_path, 'tenancy_id', v_tenancy);
end;
$$;

-- The signed-in tenant's own ID: a new slot when the first upload didn't arrive.
create or replace function public.resend_join_id(p_token text, p_doc_type public.id_doc_type)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.invites := public.invite_for_token(p_token);
  t public.tenancies;
  v_doc uuid := public.uuid_v7();
  v_path text;
begin
  select t2.* into t from public.tenancies t2 join public.tenants x on x.id = t2.tenant_id
  where t2.id = v.tenancy_id and x.user_id = auth.uid() and auth.uid() is not null;
  if t.id is null then
    raise exception 'Link not found' using errcode = 'P0002';
  end if;
  if p_doc_type is null then
    raise exception 'Pick your ID type' using errcode = '22023';
  end if;
  if exists (select 1 from public.id_documents where tenancy_id = t.id and status in ('uploaded', 'accepted')) then
    raise exception 'Your PG already has your ID' using errcode = '22023';
  end if;
  update public.id_documents set status = 'replaced' where tenancy_id = t.id and status = 'awaiting_file';
  v_path := 'org/' || t.org_id || '/ids/' || v_doc;
  insert into public.id_documents (id, org_id, tenancy_id, doc_type, storage_path)
  values (v_doc, t.org_id, t.id, p_doc_type, v_path);
  return jsonb_build_object('doc_id', v_doc, 'path', v_path);
end;
$$;

-- No approval step: an ID that arrives for the tenant's own stay is accepted.
create or replace function public.mark_join_id_uploaded(p_doc_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.id_documents;
  o record;
begin
  select d2.* into d from public.id_documents d2
  join public.tenancies t on t.id = d2.tenancy_id
  join public.tenants x on x.id = t.tenant_id
  where d2.id = p_doc_id and x.user_id = auth.uid() and auth.uid() is not null
  for update of d2;
  if d.id is null or d.status <> 'awaiting_file' then
    raise exception 'Upload not found' using errcode = 'P0002';
  end if;
  select (metadata ->> 'mimetype') as mime, (metadata ->> 'size')::integer as size into o
  from storage.objects where bucket_id = 'ids' and name = d.storage_path;
  if not found then
    raise exception 'The file did not arrive. Please try again.' using errcode = '22023';
  end if;
  update public.id_documents
     set status = 'accepted', uploaded_at = now(),
         content_type = case when o.mime in ('image/jpeg', 'image/png', 'application/pdf') then o.mime end,
         size_bytes = case when o.size between 1 and 5242880 then o.size end
   where id = d.id;
  perform public.write_audit(d.org_id, 'id.uploaded', 'id_documents', d.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Owner: Approve rate / Flag.
-- ---------------------------------------------------------------------------
create or replace function public.decide_rate(p_decision_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rate_decisions;
  t public.tenancies;
  v_from date;
begin
  select * into r from public.rate_decisions where id = p_decision_id for update;
  if r.id is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(r.org_id);
  if r.status <> 'waiting' then
    raise exception 'You already decided this' using errcode = '22023';
  end if;
  select * into t from public.tenancies where id = r.tenancy_id;

  if p_approve then
    if exists (select 1 from public.tenancy_terms where tenancy_id = t.id and effective_from > t.join_date) then
      raise exception 'The rent for this stay was already changed' using errcode = '22023';
    end if;
    -- The offered rent applies from the first day not yet billed.
    v_from := greatest(t.join_date, coalesce(t.bill_from, t.join_date),
      coalesce((select max(period_to) + 1 from public.invoices where tenancy_id = t.id and kind = 'rent'), t.join_date));
    if t.move_out_date is null or v_from <= t.move_out_date then
      if v_from = t.join_date then
        -- Nothing was billed on the standard term yet: it is replaced, not ended.
        delete from public.tenancy_terms where tenancy_id = t.id and effective_from = t.join_date;
      end if;
      insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by)
      values (t.org_id, t.id, v_from, r.offered_rent, '[]'::jsonb, auth.uid());
    end if;
  end if;
  update public.rate_decisions
     set status = case when p_approve then 'approved'::public.rate_status else 'flagged'::public.rate_status end,
         decided_by = auth.uid(), decided_at = now()
   where id = r.id;
  perform public.write_audit(r.org_id, case when p_approve then 'rate.approved' else 'rate.flagged' end,
    'rate_decisions', r.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- The anonymous joining path is gone: tenants sign in first.
-- ---------------------------------------------------------------------------
drop function public.submit_joining(text, text, text, text, public.id_doc_type, text, boolean);
drop function public.id_upload_slot(text, public.id_doc_type);
drop function public.mark_id_uploaded(text, uuid);

-- ---------------------------------------------------------------------------
-- The residents' week keeps what residents told us when it locks.
-- ---------------------------------------------------------------------------
create or replace function public.lock_residents(p_property_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := public.require_pg_owner(p_property_id);
  l public.residents_links;
  c public.resident_claims;
  v_waiting integer;
  v_today date := public.today_ist();
  v_tenancy uuid;
  v_invoice uuid;
  v_count integer := 0;
begin
  select * into l from public.residents_links where property_id = p_property_id for update;
  if l.id is null then
    raise exception 'This PG has no residents'' link' using errcode = 'P0002';
  end if;
  if l.locked_at is not null then
    raise exception 'The resident list is already locked' using errcode = '22023';
  end if;
  select count(*) into v_waiting from public.resident_claims where link_id = l.id and status = 'waiting';
  if v_waiting > 0 then
    raise exception 'Check the % waiting first', v_waiting using errcode = '22023';
  end if;

  for c in select * from public.resident_claims where link_id = l.id and status = 'confirmed'
           order by created_at loop
    v_tenancy := public.add_tenant(c.bed_id, c.full_name, c.phone, c.email, v_today, c.monthly_rent);
    -- Bills start next month; this month is settled by the opening balance below.
    update public.tenancies set bill_from = (date_trunc('month', v_today) + interval '1 month')::date
    where id = v_tenancy;
    update public.tenants
       set user_id = coalesce(c.user_id, user_id), work = c.work, home_town = c.home_town,
           family_name = c.family_name, family_relation = c.family_relation, family_phone = c.family_phone
     where id = (select tenant_id from public.tenancies where id = v_tenancy);
    if not c.paid_this_month then
      insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
      values (v_org, p_property_id, v_tenancy, 'opening', v_today, auth.uid())
      returning id into v_invoice;
      insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
      values (v_org, v_invoice, v_tenancy, 'opening', 'This month''s rent', c.monthly_rent, auth.uid());
    end if;
    if c.deposit_held > 0 then
      insert into public.deposit_ledger (org_id, property_id, tenancy_id, kind, amount, note, on_date, created_by)
      values (v_org, p_property_id, v_tenancy, 'received', c.deposit_held, 'Held before DwellDesk', v_today, auth.uid());
    end if;
    update public.id_documents set tenancy_id = v_tenancy,
      status = case when status = 'uploaded' then 'accepted'::public.id_doc_status else status end
    where claim_id = c.id;
    update public.consents set tenancy_id = v_tenancy where claim_id = c.id;
    update public.resident_claims set tenancy_id = v_tenancy where id = c.id;
    v_count := v_count + 1;
  end loop;

  update public.residents_links set locked_at = now(), locked_by = auth.uid() where id = l.id;
  perform public.write_audit(v_org, 'residents.locked', 'properties', p_property_id,
    jsonb_build_object('residents', v_count));
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function public.standard_rent_for_bed(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'public.create_bed_link(uuid, date, bigint, bigint, text[], text, text)',
    'public.join_bed(text, text, text, text, text, text, text, text, public.id_doc_type, text, boolean)',
    'public.resend_join_id(text, public.id_doc_type)',
    'public.mark_join_id_uploaded(uuid)',
    'public.decide_rate(uuid, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Owner: cancel a booking that hasn't started (the tenant backed out before moving in).
-- ---------------------------------------------------------------------------
create or replace function public.cancel_application(p_tenancy_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
begin
  if not (v.status = 'pending' or (v.status = 'active' and v.join_date > public.today_ist())) then
    raise exception 'Only a booking that hasn''t started can be cancelled' using errcode = '22023';
  end if;
  if exists (select 1 from public.payments where tenancy_id = v.id and status in ('pending', 'confirmed')) then
    raise exception 'They have paid already. Talk to them, then settle it as a move-out.' using errcode = '22023';
  end if;
  -- Nothing is owed for a stay that never started: each bill line is reversed.
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, cancels_line_id, created_by)
  select l.org_id, l.invoice_id, l.tenancy_id, 'credit', 'Booking cancelled', -l.amount, l.id, auth.uid()
  from public.invoice_lines l
  where l.tenancy_id = v.id and l.kind <> 'credit'
    and not exists (select 1 from public.invoice_lines c where c.cancels_line_id = l.id);
  update public.bed_assignments set status = 'cancelled' where tenancy_id = v.id;
  update public.tenancies set status = 'cancelled' where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.application_cancelled', 'tenancies', v.id);
end;
$$;
