-- Existing residents: one link, check and lock (roadmap 1.6).
-- Spec: docs/specs/2026-12-19-residents-week/spec.md

create type public.claim_status as enum ('waiting', 'confirmed', 'rejected');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.residents_links (
  id             uuid primary key default public.uuid_v7(),
  org_id         uuid not null,
  property_id    uuid not null unique,
  version        integer not null default 1 check (version > 0),
  token_hash     bytea not null unique,
  closes_at      timestamptz not null,
  locked_at      timestamptz,
  locked_by      uuid references auth.users (id),
  empty_bed_ids  uuid[] not null default '{}',
  created_by     uuid not null references auth.users (id),
  created_at     timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  unique (org_id, id)
);

create table public.resident_claims (
  id               uuid primary key default public.uuid_v7(),
  org_id           uuid not null,
  property_id      uuid not null,
  link_id          uuid not null,
  bed_id           uuid not null,
  user_id          uuid references auth.users (id),
  source           text not null check (source in ('resident', 'staff')),
  status           public.claim_status not null default 'waiting',
  full_name        text not null check (length(btrim(full_name)) between 1 and 120),
  phone            text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  email            text check (email is null or public.is_valid_email(email)),
  work             text check (work is null or length(work) <= 120),
  home_town        text check (home_town is null or length(home_town) <= 80),
  family_name      text check (family_name is null or length(btrim(family_name)) between 1 and 120),
  family_relation  text check (family_relation is null or family_relation in ('Father', 'Mother', 'Guardian', 'Sibling', 'Spouse', 'Other')),
  family_phone     text check (family_phone is null or family_phone ~ '^\+91[6-9][0-9]{9}$'),
  monthly_rent     bigint check (monthly_rent is null or (monthly_rent > 0 and monthly_rent % 100 = 0)),
  deposit_held     bigint check (deposit_held is null or (deposit_held >= 0 and deposit_held % 100 = 0)),
  paid_this_month  boolean,
  decided_by       uuid references auth.users (id),
  decided_at       timestamptz,
  tenancy_id       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (org_id, link_id) references public.residents_links (org_id, id),
  foreign key (org_id, property_id, bed_id) references public.beds (org_id, property_id, id),
  foreign key (org_id, tenancy_id) references public.tenancies (org_id, id),
  unique (org_id, id),
  check (status <> 'confirmed' or (monthly_rent is not null and deposit_held is not null and paid_this_month is not null)),
  check (source = 'staff' or user_id is not null)
);
-- Two live claims on one bed are impossible.
create unique index resident_claims_one_per_bed on public.resident_claims (bed_id)
  where status in ('waiting', 'confirmed');
-- One live claim per person per link.
create unique index resident_claims_one_per_user on public.resident_claims (link_id, user_id)
  where status in ('waiting', 'confirmed') and user_id is not null;
create index resident_claims_property_idx on public.resident_claims (org_id, property_id);

create trigger resident_claims_touch before update on public.resident_claims
  for each row execute function public.touch_updated_at();

-- IDs and consent belong to a claim until the list is locked.
alter table public.id_documents alter column tenancy_id drop not null;
alter table public.id_documents add column claim_id uuid;
alter table public.id_documents add constraint id_documents_claim_fk
  foreign key (org_id, claim_id) references public.resident_claims (org_id, id);
alter table public.id_documents add constraint id_documents_owner_check
  check (tenancy_id is not null or claim_id is not null);
create index id_documents_claim_idx on public.id_documents (claim_id);

alter table public.consents alter column tenancy_id drop not null;
alter table public.consents add column claim_id uuid;
alter table public.consents add constraint consents_claim_fk
  foreign key (org_id, claim_id) references public.resident_claims (org_id, id);
alter table public.consents add constraint consents_owner_check
  check (tenancy_id is not null or claim_id is not null);

-- The resident's own sign-in, for their page (1.16).
alter table public.tenants add column user_id uuid references auth.users (id);
create index tenants_user_idx on public.tenants (user_id);

-- ---------------------------------------------------------------------------
-- Grants and RLS: staff of the PG read; every write goes through functions.
-- ---------------------------------------------------------------------------
revoke all on public.residents_links, public.resident_claims from anon, authenticated;
grant select on public.residents_links, public.resident_claims to authenticated;
alter table public.residents_links enable row level security;
alter table public.residents_links force row level security;
alter table public.resident_claims enable row level security;
alter table public.resident_claims force row level security;
create policy residents_links_select on public.residents_links for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));
create policy resident_claims_select on public.resident_claims for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- Owner, or a warden assigned to the PG. Returns the org.
create or replace function public.require_pg_staff(p_property_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select org_id into v_org from public.properties where id = p_property_id;
  if v_org is null then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.auth_property_ids(v_org) x where x = p_property_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke execute on function public.require_pg_staff(uuid) from public, anon, authenticated;

create or replace function public.residents_token_for(p_org_id uuid, p_property_id uuid, p_version integer)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select rtrim(translate(encode(extensions.hmac(
           convert_to('residents:' || p_property_id::text || ':' || p_version::text, 'UTF8'), s.link_key, 'sha256'),
           'base64'), '+/', '-_'), '=')
  from public.org_secrets s where s.org_id = p_org_id;
$$;
revoke execute on function public.residents_token_for(uuid, uuid, integer) from public, anon, authenticated;

-- Creates the PG's residents' link (10 days) if it has none. Called by go_live.
create or replace function public.open_residents_link(p_property_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := public.require_pg_owner(p_property_id);
begin
  insert into public.org_secrets (org_id) values (v_org) on conflict do nothing;
  insert into public.residents_links (org_id, property_id, token_hash, closes_at, created_by)
  values (v_org, p_property_id,
          extensions.digest(public.residents_token_for(v_org, p_property_id, 1), 'sha256'),
          now() + interval '10 days', auth.uid())
  on conflict (property_id) do nothing;
end;
$$;
revoke execute on function public.open_residents_link(uuid) from public, anon, authenticated;

-- Staff: the link's token, to share it again.
create or replace function public.residents_link_token(p_property_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := public.require_pg_staff(p_property_id);
  l public.residents_links;
begin
  select * into l from public.residents_links where property_id = p_property_id;
  if l.id is null then
    raise exception 'This PG has no residents'' link' using errcode = 'P0002';
  end if;
  return public.residents_token_for(v_org, p_property_id, l.version);
end;
$$;

create or replace function public.residents_link_for_token(p_token text)
returns public.residents_links
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.residents_links
  where p_token ~ '^[A-Za-z0-9_-]{43}$' and token_hash = extensions.digest(p_token, 'sha256');
$$;
revoke execute on function public.residents_link_for_token(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Go live opens the residents' link.
-- ---------------------------------------------------------------------------
create or replace function public.go_live(p_property_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := public.require_pg_owner(p_property_id);
  v_missing smallint;
begin
  if exists (select 1 from public.properties where id = p_property_id and live_at is not null) then
    return;
  end if;
  if not exists (select 1 from public.property_settings where property_id = p_property_id and upi_id is not null) then
    raise exception 'Add the UPI ID rent should go to (step 1)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.beds where property_id = p_property_id) then
    raise exception 'Add your rooms and beds (step 3)' using errcode = '22023';
  end if;
  select min(sizes.n) into v_missing
  from (select count(*)::smallint as n from public.beds b where b.property_id = p_property_id group by b.room_id) sizes
  where not exists (select 1 from public.standard_rents s
                    where s.property_id = p_property_id and s.beds_per_room = sizes.n);
  if v_missing is not null then
    raise exception 'Enter the rent per bed for % rooms (step 3)',
      case when v_missing = 1 then 'single' else v_missing || '-share' end using errcode = '22023';
  end if;

  update public.property_settings set billing_mode = coalesce(billing_mode, 'calendar')
  where property_id = p_property_id;
  update public.properties set live_at = now(), setup_step = 5 where id = p_property_id;
  perform public.open_residents_link(p_property_id);
  perform public.write_audit(v_org, 'property.live', 'properties', p_property_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- The resident's side (signed in, no membership needed)
-- ---------------------------------------------------------------------------
-- Everything the link page shows: the PG, its rooms with taken beds, and the caller's claim.
create or replace function public.residents_link_view(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.residents_links := public.residents_link_for_token(p_token);
  v jsonb;
begin
  if l.id is null then
    return null;
  end if;
  select jsonb_build_object(
    'pg_name', p.name, 'area', p.area, 'city', p.city,
    'state', case when l.locked_at is not null then 'locked'
                  when l.closes_at <= now() then 'closed' else 'open' end,
    'closes_at', l.closes_at,
    'notice_days', s.notice_days,
    'house_rules', s.house_rules,
    'confirmed', (select count(*) from public.resident_claims c where c.link_id = l.id and c.status = 'confirmed'),
    'mine', (select jsonb_build_object('status', c.status, 'full_name', c.full_name,
                                       'room', r.name, 'bed', b.label)
             from public.resident_claims c
             join public.beds b on b.id = c.bed_id join public.rooms r on r.id = b.room_id
             where c.link_id = l.id and c.user_id = auth.uid() and auth.uid() is not null
             order by c.created_at desc limit 1),
    'floors', coalesce((
      select jsonb_agg(jsonb_build_object('name', f.name, 'rooms', (
        select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'beds', (
          select jsonb_agg(jsonb_build_object(
            'id', b.id, 'label', b.label,
            'taken', b.blocked or b.id = any (l.empty_bed_ids) or exists (
              select 1 from public.resident_claims c
              where c.bed_id = b.id and c.status in ('waiting', 'confirmed')))
            order by b.label)
          from public.beds b where b.room_id = r.id)) order by r.sort, r.name), '[]'::jsonb)
        from public.rooms r where r.floor_id = f.id)) order by f.sort)
      from public.floors f where f.property_id = l.property_id), '[]'::jsonb)
  ) into v
  from public.properties p join public.property_settings s on s.property_id = p.id
  where p.id = l.property_id;
  return v;
end;
$$;

create or replace function public.submit_residents_claim(
  p_token text,
  p_bed_id uuid,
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
  l public.residents_links := public.residents_link_for_token(p_token);
  v_user uuid := auth.uid();
  v_email text;
  v_bed public.beds;
  v_claim uuid;
  v_doc uuid := public.uuid_v7();
  v_path text;
begin
  if v_user is null then
    raise exception 'Please sign in first' using errcode = '42501';
  end if;
  if l.id is null then
    raise exception 'This link isn''t valid. Ask your warden for the right one.' using errcode = 'P0002';
  end if;
  if l.locked_at is not null or l.closes_at <= now() then
    raise exception 'This link has closed. Talk to your warden.' using errcode = '22023';
  end if;
  select * into v_bed from public.beds where id = p_bed_id and property_id = l.property_id;
  if v_bed.id is null then
    raise exception 'Pick your room and bed' using errcode = '22023';
  end if;
  if v_bed.blocked or v_bed.id = any (l.empty_bed_ids) then
    raise exception 'That bed isn''t available. Pick your own bed.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_full_name, ''))) not between 1 and 120 then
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
  if p_doc_type is null then
    raise exception 'Pick your ID type' using errcode = '22023';
  end if;
  if p_accepted is not true or p_notice_version is null then
    raise exception 'Please agree to the house rules and privacy notice' using errcode = '22023';
  end if;
  if exists (select 1 from public.resident_claims
             where link_id = l.id and user_id = v_user and status in ('waiting', 'confirmed')) then
    raise exception 'You''ve already sent your details' using errcode = '23505';
  end if;

  select lower(email) into v_email from auth.users where id = v_user and email_confirmed_at is not null;
  begin
    insert into public.resident_claims (org_id, property_id, link_id, bed_id, user_id, source,
      full_name, phone, email, work, home_town, family_name, family_relation, family_phone)
    values (l.org_id, l.property_id, l.id, v_bed.id, v_user, 'resident',
      btrim(p_full_name), p_phone, v_email, nullif(btrim(coalesce(p_work, '')), ''),
      nullif(btrim(coalesce(p_home_town, '')), ''), btrim(p_family_name), p_family_relation, p_family_phone)
    returning id into v_claim;
  exception when unique_violation then
    raise exception 'Someone has already said this bed is theirs. Pick your own bed, or talk to your warden.'
      using errcode = '23505';
  end;

  insert into public.consents (org_id, claim_id, notice_version, rules_text)
  values (l.org_id, v_claim, p_notice_version,
          (select house_rules from public.property_settings where property_id = l.property_id));
  v_path := 'org/' || l.org_id || '/ids/' || v_doc;
  insert into public.id_documents (id, org_id, claim_id, doc_type, storage_path)
  values (v_doc, l.org_id, v_claim, p_doc_type, v_path);

  perform public.write_audit(l.org_id, 'claim.submitted', 'resident_claims', v_claim);
  return jsonb_build_object('doc_id', v_doc, 'path', v_path);
end;
$$;

-- After the server stored the cleaned file in the issued slot.
create or replace function public.mark_claim_id_uploaded(p_doc_id uuid)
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
  join public.resident_claims c on c.id = d2.claim_id
  where d2.id = p_doc_id and c.user_id = auth.uid() and auth.uid() is not null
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
     set status = 'uploaded', uploaded_at = now(),
         content_type = case when o.mime in ('image/jpeg', 'image/png', 'application/pdf') then o.mime end,
         size_bytes = case when o.size between 1 and 5242880 then o.size end
   where id = d.id;
  perform public.write_audit(d.org_id, 'id.uploaded', 'id_documents', d.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff: check, add, empty, lock
-- ---------------------------------------------------------------------------
create or replace function public.open_link_for_claim(p_claim_id uuid)
returns public.resident_claims
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.resident_claims;
begin
  select * into c from public.resident_claims where id = p_claim_id for update;
  if c.id is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  perform public.require_pg_staff(c.property_id);
  if exists (select 1 from public.residents_links where id = c.link_id and locked_at is not null) then
    raise exception 'The resident list is already locked' using errcode = '22023';
  end if;
  return c;
end;
$$;
revoke execute on function public.open_link_for_claim(uuid) from public, anon, authenticated;

create or replace function public.confirm_claim(
  p_claim_id uuid, p_monthly_rent bigint, p_deposit_held bigint, p_paid_this_month boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.resident_claims := public.open_link_for_claim(p_claim_id);
begin
  if c.status = 'rejected' then
    raise exception 'This one was marked not living here' using errcode = '22023';
  end if;
  perform public.assert_rent(p_monthly_rent, '[]'::jsonb);
  if p_deposit_held is null or p_deposit_held < 0 or p_deposit_held % 100 <> 0 then
    raise exception 'Enter the deposit held in whole rupees' using errcode = '22023';
  end if;
  update public.resident_claims
  set status = 'confirmed', monthly_rent = p_monthly_rent, deposit_held = p_deposit_held,
      paid_this_month = coalesce(p_paid_this_month, false), decided_by = auth.uid(), decided_at = now()
  where id = c.id;
  perform public.write_audit(c.org_id, 'claim.confirmed', 'resident_claims', c.id);
end;
$$;

-- "Edit" on a confirmed one sends it back to waiting.
create or replace function public.reopen_claim(p_claim_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.resident_claims := public.open_link_for_claim(p_claim_id);
begin
  if c.status <> 'confirmed' then
    return;
  end if;
  update public.resident_claims set status = 'waiting', decided_by = null, decided_at = null where id = c.id;
end;
$$;

-- "Not living here". Their ID becomes due for deletion.
create or replace function public.reject_claim(p_claim_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.resident_claims := public.open_link_for_claim(p_claim_id);
begin
  if c.status = 'rejected' then
    return;
  end if;
  update public.resident_claims set status = 'rejected', decided_by = auth.uid(), decided_at = now()
  where id = c.id;
  perform public.write_audit(c.org_id, 'claim.rejected', 'resident_claims', c.id);
end;
$$;

-- Staff add someone living in a grey bed: confirmed straight away, no ID or account.
create or replace function public.add_resident_claim(
  p_bed_id uuid, p_full_name text, p_phone text,
  p_monthly_rent bigint, p_deposit_held bigint, p_paid_this_month boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bed public.beds;
  l public.residents_links;
  v_id uuid;
begin
  select * into v_bed from public.beds where id = p_bed_id;
  if v_bed.id is null then
    raise exception 'Bed not found' using errcode = 'P0002';
  end if;
  perform public.require_pg_staff(v_bed.property_id);
  select * into l from public.residents_links where property_id = v_bed.property_id;
  if l.id is null or l.locked_at is not null then
    raise exception 'The resident list is already locked' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_full_name, ''))) not between 1 and 120 then
    raise exception 'Enter their name' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  end if;
  perform public.assert_rent(p_monthly_rent, '[]'::jsonb);
  if p_deposit_held is null or p_deposit_held < 0 or p_deposit_held % 100 <> 0 then
    raise exception 'Enter the deposit held in whole rupees' using errcode = '22023';
  end if;
  update public.residents_links set empty_bed_ids = array_remove(empty_bed_ids, v_bed.id) where id = l.id;
  begin
    insert into public.resident_claims (org_id, property_id, link_id, bed_id, source, status,
      full_name, phone, monthly_rent, deposit_held, paid_this_month, decided_by, decided_at)
    values (l.org_id, l.property_id, l.id, v_bed.id, 'staff', 'confirmed',
      btrim(p_full_name), p_phone, p_monthly_rent, p_deposit_held, coalesce(p_paid_this_month, false),
      auth.uid(), now())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Someone has already claimed this bed' using errcode = '23505';
  end;
  perform public.write_audit(l.org_id, 'claim.added', 'resident_claims', v_id);
  return v_id;
end;
$$;

create or replace function public.mark_bed_empty(p_bed_id uuid, p_empty boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bed public.beds;
  l public.residents_links;
begin
  select * into v_bed from public.beds where id = p_bed_id;
  if v_bed.id is null then
    raise exception 'Bed not found' using errcode = 'P0002';
  end if;
  perform public.require_pg_staff(v_bed.property_id);
  select * into l from public.residents_links where property_id = v_bed.property_id for update;
  if l.id is null or l.locked_at is not null then
    raise exception 'The resident list is already locked' using errcode = '22023';
  end if;
  if p_empty and exists (select 1 from public.resident_claims
                         where bed_id = v_bed.id and status in ('waiting', 'confirmed')) then
    raise exception 'Someone has claimed this bed' using errcode = '22023';
  end if;
  update public.residents_links
  set empty_bed_ids = case when p_empty then array_append(array_remove(empty_bed_ids, v_bed.id), v_bed.id)
                           else array_remove(empty_bed_ids, v_bed.id) end
  where id = l.id;
end;
$$;

-- Owner: confirmed claims become residents. Returns how many.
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
    if c.user_id is not null then
      update public.tenants set user_id = c.user_id
      where id = (select tenant_id from public.tenancies where id = v_tenancy);
    end if;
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
-- ID clean-up also covers IDs sent by people who don't live here.
-- ---------------------------------------------------------------------------
create or replace function public.id_deletion_due(p_property_id uuid)
returns table (doc_id uuid, tenancy_id uuid, tenant_name text, reason text, left_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (
    select d.id, t.id, tn.full_name,
           case when d.status = 'replaced' then 'replaced'
                when t.status = 'cancelled' then 'cancelled'
                else 'left' end,
           case when d.status <> 'replaced' and t.status <> 'cancelled' then t.move_out_date end
    from public.id_documents d
    join public.tenancies t on t.org_id = d.org_id and t.id = d.tenancy_id
    join public.tenants tn on tn.org_id = t.org_id and tn.id = t.tenant_id
    join public.property_settings s on s.property_id = t.property_id
    where t.property_id = p_property_id
      and public.auth_is_owner(t.org_id)
      and d.status <> 'deleted'
      and (d.status = 'replaced'
           or t.status = 'cancelled'
           or (exists (select 1 from public.settlements x where x.tenancy_id = t.id)
               and t.move_out_date + s.id_retention_days < public.today_ist()))
    union all
    select d.id, null::uuid, c.full_name, 'cancelled', null::date
    from public.id_documents d
    join public.resident_claims c on c.org_id = d.org_id and c.id = d.claim_id
    where d.tenancy_id is null and c.property_id = p_property_id
      and public.auth_is_owner(c.org_id)
      and d.status <> 'deleted'
      and (c.status = 'rejected' or d.status = 'replaced')
  ) x
  order by 5 nulls first, 3;
$$;

-- ---------------------------------------------------------------------------
-- No Excel import (18 Dec plan): the residents' link replaces it.
-- ---------------------------------------------------------------------------
drop function public.import_tenants(uuid, jsonb);

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.residents_link_token(uuid)',
    'public.submit_residents_claim(text, uuid, text, text, text, text, text, text, text, public.id_doc_type, text, boolean)',
    'public.mark_claim_id_uploaded(uuid)',
    'public.confirm_claim(uuid, bigint, bigint, boolean)',
    'public.reopen_claim(uuid)',
    'public.reject_claim(uuid)',
    'public.add_resident_claim(uuid, text, text, bigint, bigint, boolean)',
    'public.mark_bed_empty(uuid, boolean)',
    'public.lock_residents(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
-- The landing page works before sign-in.
revoke execute on function public.residents_link_view(text) from public;
grant execute on function public.residents_link_view(text) to anon, authenticated;

-- Staff: the deposit rule, to prefill "deposit held" (property_settings is owner-only).
create or replace function public.residents_week_deposit_months(p_property_id uuid)
returns smallint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_pg_staff(p_property_id);
  return (select deposit_months from public.property_settings where property_id = p_property_id);
end;
$$;
revoke execute on function public.residents_week_deposit_months(uuid) from public, anon;
grant execute on function public.residents_week_deposit_months(uuid) to authenticated;
