-- Joining link, ID upload and owner approval (roadmap 1.7, 1.8, 1.9).
-- Spec: docs/specs/2026-12-14-joining-and-approval/spec.md
-- Domain rule 3: no ID number anywhere. id_documents has a type and a storage path only.

create type public.id_doc_type as enum ('aadhaar', 'pan', 'driving_licence', 'passport', 'voter_id', 'other');
create type public.id_doc_status as enum ('awaiting_file', 'uploaded', 'accepted', 'rejected', 'replaced');

alter table public.property_settings
  add column house_rules text check (house_rules is null or length(house_rules) <= 3000);
grant update (house_rules) on public.property_settings to authenticated;

create table public.invites (
  id            uuid primary key default public.uuid_v7(),
  org_id        uuid not null,
  property_id   uuid not null,
  bed_id        uuid not null,
  join_date     date not null,
  monthly_rent  bigint check (monthly_rent is null or (monthly_rent > 0 and monthly_rent % 100 = 0)),
  deposit       bigint check (deposit is null or (deposit >= 0 and deposit % 100 = 0)),
  token_hash    bytea not null unique,
  created_by    uuid not null references auth.users (id),
  created_role  text not null check (created_role in ('owner', 'warden')),
  expires_at    timestamptz not null,
  used_at       timestamptz,
  tenancy_id    uuid,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  foreign key (org_id, tenancy_id) references public.tenancies (org_id, id),
  check ((used_at is null) = (tenancy_id is null))
);
create index invites_org_property_idx on public.invites (org_id, property_id);
create index invites_bed_idx on public.invites (bed_id);

create table public.id_documents (
  id             uuid primary key default public.uuid_v7(),
  org_id         uuid not null,
  tenancy_id     uuid not null,
  doc_type       public.id_doc_type not null,
  storage_path   text not null unique check (storage_path ~ '^org/[0-9a-f-]{36}/ids/[0-9a-f-]{36}$'),
  status         public.id_doc_status not null default 'awaiting_file',
  content_type   text check (content_type is null or content_type in ('image/jpeg', 'image/png', 'application/pdf')),
  size_bytes     integer check (size_bytes is null or size_bytes between 1 and 5242880),
  reject_reason  text check (reject_reason is null or length(reject_reason) <= 200),
  uploaded_at    timestamptz,
  created_at     timestamptz not null default now(),
  foreign key (org_id, tenancy_id) references public.tenancies (org_id, id)
);
create index id_documents_tenancy_idx on public.id_documents (tenancy_id);

create table public.consents (
  id              uuid primary key default public.uuid_v7(),
  org_id          uuid not null,
  tenancy_id      uuid not null,
  notice_version  text not null check (notice_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  rules_text      text check (rules_text is null or length(rules_text) <= 3000),
  accepted_at     timestamptz not null default now(),
  foreign key (org_id, tenancy_id) references public.tenancies (org_id, id)
);
create index consents_tenancy_idx on public.consents (tenancy_id);

-- Owner only (rule 2: wardens never see ID documents). No direct writes.
revoke all on public.invites, public.id_documents, public.consents from anon, authenticated;
grant select on public.invites, public.id_documents, public.consents to authenticated;
alter table public.invites enable row level security;
alter table public.invites force row level security;
alter table public.id_documents enable row level security;
alter table public.id_documents force row level security;
alter table public.consents enable row level security;
alter table public.consents force row level security;
create policy invites_select on public.invites for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));
create policy id_documents_select on public.id_documents for select to authenticated
  using (public.auth_is_owner(org_id));
create policy consents_select on public.consents for select to authenticated
  using (public.auth_is_owner(org_id));

-- ---------------------------------------------------------------------------
-- Private bucket for ID files (1.8)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ids', 'ids', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- A file may only land on a path the database just issued (awaiting_file, < 30 minutes old).
create or replace function public.id_upload_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.id_documents d
    where d.storage_path = p_name and d.status = 'awaiting_file'
      and d.created_at > now() - interval '30 minutes'
  );
$$;

-- The owner may read (sign) an ID file only within 5 minutes of logging their own view of it.
create or replace function public.id_view_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.id_documents d
    where d.storage_path = p_name
      and public.auth_is_owner(d.org_id)
      and exists (
        select 1 from public.audit_log a
        where a.org_id = d.org_id and a.action = 'id.viewed' and a.entity_id = d.id
          and a.actor_id = auth.uid() and a.created_at > now() - interval '5 minutes'
      )
  );
$$;

create policy ids_insert_issued_slot on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'ids' and public.id_upload_allowed(name));
create policy ids_select_owner_after_log on storage.objects for select to authenticated
  using (bucket_id = 'ids' and public.id_view_allowed(name));

-- ---------------------------------------------------------------------------
-- Bed status: a pending application (assignment 'reserved') shows as Reserved, never Occupied.
-- Same columns as 1.4.
-- ---------------------------------------------------------------------------
create or replace view public.bed_status with (security_invoker = true) as
select
  b.id as bed_id,
  b.org_id,
  b.property_id,
  b.room_id,
  b.label,
  case
    when b.blocked then 'blocked'
    when cur.id is not null and cur.to_date is not null then 'on_notice'
    when cur.id is not null then 'occupied'
    when nxt.id is not null then 'reserved'
    else 'vacant'
  end as status,
  cur.tenancy_id,
  cur_tenant.full_name as tenant_name,
  cur_tenancy.join_date,
  cur.from_date as in_bed_since,
  cur.to_date as leaving_on,
  nxt.tenancy_id as next_tenancy_id,
  nxt_tenant.full_name as next_tenant_name,
  nxt.from_date as joining_on
from public.beds b
left join lateral (
  select a.* from public.bed_assignments a
  where a.bed_id = b.id and a.status = 'active' and a.period @> public.today_ist()
  limit 1
) cur on true
left join public.tenancies cur_tenancy on cur_tenancy.id = cur.tenancy_id
left join public.tenants cur_tenant on cur_tenant.id = cur_tenancy.tenant_id
left join lateral (
  select a.* from public.bed_assignments a
  where a.bed_id = b.id and a.status <> 'cancelled'
    and (a.from_date > public.today_ist() or (a.status = 'reserved' and a.period @> public.today_ist()))
  order by a.from_date
  limit 1
) nxt on true
left join public.tenancies nxt_tenancy on nxt_tenancy.id = nxt.tenancy_id
left join public.tenants nxt_tenant on nxt_tenant.id = nxt_tenancy.tenant_id;

-- ---------------------------------------------------------------------------
-- 1.7 Invites (owner or warden of the building)
-- ---------------------------------------------------------------------------
create or replace function public.create_invite(
  p_bed_id uuid,
  p_join_date date,
  p_monthly_rent bigint default null,
  p_deposit bigint default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bed public.beds;
  v_role text;
  v_token text;
  v_id uuid;
begin
  select * into v_bed from public.beds where id = p_bed_id;
  if v_bed.id is null or v_bed.property_id not in (select public.auth_property_ids(v_bed.org_id)) then
    raise exception 'Bed not found' using errcode = 'P0002';
  end if;
  v_role := case when public.auth_is_owner(v_bed.org_id) then 'owner' else 'warden' end;
  if v_role = 'warden' and (p_monthly_rent is not null or p_deposit is not null) then
    raise exception 'Only the owner sets rent and deposit' using errcode = '42501';
  end if;
  if v_bed.blocked then
    raise exception 'This bed is blocked' using errcode = '22023';
  end if;
  if p_join_date is null or p_join_date < public.today_ist() or p_join_date > public.today_ist() + 90 then
    raise exception 'Pick a joining date in the next 90 days' using errcode = '22023';
  end if;
  if p_monthly_rent is not null then
    perform public.assert_rent(p_monthly_rent, '[]'::jsonb);
  end if;
  if exists (
    select 1 from public.bed_assignments a
    where a.bed_id = v_bed.id and a.status <> 'cancelled'
      and a.period && daterange(p_join_date, null, '[)')
  ) then
    raise exception 'This bed is not free from that date' using errcode = '23P01';
  end if;

  -- One open invite per bed: a new link replaces the old one.
  update public.invites set revoked_at = now()
  where bed_id = v_bed.id and used_at is null and revoked_at is null;

  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.invites (org_id, property_id, bed_id, join_date, monthly_rent, deposit, token_hash,
                              created_by, created_role, expires_at)
  values (v_bed.org_id, v_bed.property_id, v_bed.id, p_join_date, p_monthly_rent, p_deposit,
          extensions.digest(v_token, 'sha256'), auth.uid(), v_role, now() + interval '7 days')
  returning id into v_id;
  perform public.write_audit(v_bed.org_id, 'invite.created', 'invites', v_id);
  return v_token;
end;
$$;

create or replace function public.revoke_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.invites;
begin
  select * into v from public.invites where id = p_invite_id;
  if v.id is null or v.property_id not in (select public.auth_property_ids(v.org_id)) then
    raise exception 'Link not found' using errcode = 'P0002';
  end if;
  if v.used_at is not null then
    raise exception 'This link was already used' using errcode = '22023';
  end if;
  update public.invites set revoked_at = coalesce(revoked_at, now()) where id = v.id;
  perform public.write_audit(v.org_id, 'invite.revoked', 'invites', v.id);
end;
$$;

-- The invite behind a joining token: open (unused, not expired) or used for a still-pending tenancy.
create or replace function public.invite_for_token(p_token text)
returns public.invites
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.invites;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v from public.invites
  where token_hash = extensions.digest(p_token, 'sha256') and revoked_at is null;
  if v.id is null then
    return null;
  end if;
  if v.used_at is null and v.expires_at <= now() then
    return null;
  end if;
  return v;
end;
$$;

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
  d public.id_documents;
begin
  if v.id is null then
    return null;
  end if;
  if v.tenancy_id is not null then
    select * into t from public.tenancies where id = v.tenancy_id;
    select * into d from public.id_documents where tenancy_id = t.id and status <> 'replaced'
    order by created_at desc limit 1;
  end if;
  return jsonb_build_object(
    'pg_name', (select name from public.organizations where id = v.org_id),
    'property', (select jsonb_build_object('name', p.name, 'city', p.city) from public.properties p where p.id = v.property_id),
    'place', (select 'Room ' || r.name || ' · ' || b.label from public.beds b join public.rooms r on r.id = b.room_id where b.id = v.bed_id),
    'join_date', v.join_date,
    'monthly_rent', v.monthly_rent,
    'deposit', v.deposit,
    'house_rules', (select house_rules from public.property_settings where property_id = v.property_id),
    'state', case
      when t.id is null then 'open'
      when t.status = 'cancelled' then 'cancelled'
      when t.status = 'active' then 'approved'
      when d.id is null or d.status in ('awaiting_file', 'rejected') then 'needs_id'
      else 'submitted' end,
    'first_name', case when t.id is null then null
                  else (select split_part(full_name, ' ', 1) from public.tenants where id = t.tenant_id) end,
    'reject_reason', case when d.status = 'rejected' then d.reject_reason end
  );
end;
$$;

-- Step 3 sends everything: tenant, pending tenancy, reserved bed, consent and an upload slot.
create or replace function public.submit_joining(
  p_token text,
  p_full_name text,
  p_phone text,
  p_email text,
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
  v public.invites := public.invite_for_token(p_token);
  v_name text := btrim(coalesce(p_full_name, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_tenant uuid;
  v_tenancy uuid;
  v_doc uuid := public.uuid_v7();
  v_path text;
begin
  if v.id is null then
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
  if v_email is not null and not public.is_valid_email(v_email) then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if p_doc_type is null then
    raise exception 'Pick your ID type' using errcode = '22023';
  end if;
  if p_accepted is not true or p_notice_version is null then
    raise exception 'Please agree to the privacy notice and house rules' using errcode = '22023';
  end if;

  select id into v_tenant from public.tenants where org_id = v.org_id and phone = p_phone;
  if v_tenant is not null and exists (
    select 1 from public.tenancies t
    where t.tenant_id = v_tenant and t.status <> 'cancelled'
      and (t.move_out_date is null or t.move_out_date >= v.join_date)
  ) then
    raise exception 'This mobile number already has a bed here. Talk to your PG.' using errcode = '23505';
  end if;
  if v_tenant is null then
    insert into public.tenants (org_id, full_name, phone, email, created_by)
    values (v.org_id, v_name, p_phone, v_email, v.created_by)
    returning id into v_tenant;
  end if;

  insert into public.tenancies (org_id, property_id, tenant_id, status, join_date, created_by)
  values (v.org_id, v.property_id, v_tenant, 'pending', v.join_date, v.created_by)
  returning id into v_tenancy;
  begin
    insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date, status)
    values (v.org_id, v.property_id, v.bed_id, v_tenancy, v.join_date, 'reserved');
  exception when exclusion_violation then
    raise exception 'Sorry, this bed was just taken. Ask your PG for a new link.' using errcode = '23P01';
  end;

  insert into public.consents (org_id, tenancy_id, notice_version, rules_text)
  values (v.org_id, v_tenancy, p_notice_version,
          (select house_rules from public.property_settings where property_id = v.property_id));

  v_path := 'org/' || v.org_id || '/ids/' || v_doc;
  insert into public.id_documents (id, org_id, tenancy_id, doc_type, storage_path)
  values (v_doc, v.org_id, v_tenancy, p_doc_type, v_path);

  update public.invites set used_at = now(), tenancy_id = v_tenancy where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.applied', 'tenancies', v_tenancy);
  return jsonb_build_object('doc_id', v_doc, 'path', v_path);
end;
$$;

-- A new upload slot for a pending application whose ID is missing or was rejected.
create or replace function public.id_upload_slot(p_token text, p_doc_type public.id_doc_type)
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
  if v.id is null or v.tenancy_id is null then
    raise exception 'This joining link has expired. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  select * into t from public.tenancies where id = v.tenancy_id;
  if t.status <> 'pending' then
    raise exception 'Your PG has already decided on this' using errcode = '22023';
  end if;
  if exists (select 1 from public.id_documents where tenancy_id = t.id and status in ('uploaded', 'accepted')) then
    raise exception 'Your ID is already with your PG' using errcode = '22023';
  end if;
  if p_doc_type is null then
    raise exception 'Pick your ID type' using errcode = '22023';
  end if;
  update public.id_documents set status = 'replaced'
  where tenancy_id = t.id and status in ('awaiting_file', 'rejected');
  v_path := 'org/' || t.org_id || '/ids/' || v_doc;
  insert into public.id_documents (id, org_id, tenancy_id, doc_type, storage_path)
  values (v_doc, t.org_id, t.id, p_doc_type, v_path);
  return jsonb_build_object('doc_id', v_doc, 'path', v_path);
end;
$$;

-- After the server stored the cleaned file: check it is there, then mark the slot used.
create or replace function public.mark_id_uploaded(p_token text, p_doc_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.invites := public.invite_for_token(p_token);
  d public.id_documents;
  o record;
begin
  if v.id is null or v.tenancy_id is null then
    raise exception 'This joining link has expired. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  select * into d from public.id_documents where id = p_doc_id and tenancy_id = v.tenancy_id for update;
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
-- 1.8 Viewing (owner only, logged first)
-- ---------------------------------------------------------------------------
create or replace function public.log_id_view(p_doc_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.id_documents;
begin
  select * into d from public.id_documents where id = p_doc_id;
  if d.id is null then
    raise exception 'ID not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(d.org_id);
  if d.status not in ('uploaded', 'accepted', 'rejected') then
    raise exception 'No file to show' using errcode = '22023';
  end if;
  perform public.write_audit(d.org_id, 'id.viewed', 'id_documents', d.id);
  return d.storage_path;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1.9 Approval (owner)
-- ---------------------------------------------------------------------------
create or replace function public.pending_tenancy_for_owner(p_tenancy_id uuid)
returns public.tenancies
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
begin
  if v.status <> 'pending' then
    raise exception 'This application was already decided' using errcode = '22023';
  end if;
  return v;
end;
$$;

create or replace function public.request_id_reupload(p_tenancy_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.pending_tenancy_for_owner(p_tenancy_id);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_doc uuid;
begin
  if length(v_reason) not between 1 and 200 then
    raise exception 'Say what is wrong with the ID' using errcode = '22023';
  end if;
  update public.id_documents set status = 'rejected', reject_reason = v_reason
  where tenancy_id = v.id and status = 'uploaded'
  returning id into v_doc;
  if v_doc is null then
    raise exception 'There is no ID to send back' using errcode = '22023';
  end if;
  perform public.write_audit(v.org_id, 'id.rejected', 'id_documents', v_doc);
end;
$$;

create or replace function public.cancel_application(p_tenancy_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.pending_tenancy_for_owner(p_tenancy_id);
begin
  update public.bed_assignments set status = 'cancelled' where tenancy_id = v.id;
  update public.tenancies set status = 'cancelled' where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.application_cancelled', 'tenancies', v.id);
end;
$$;

create or replace function public.approve_tenancy(p_tenancy_id uuid, p_monthly_rent bigint, p_deposit bigint default 0)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.pending_tenancy_for_owner(p_tenancy_id);
  v_doc uuid;
  v_invoice uuid;
begin
  perform public.assert_rent(p_monthly_rent, '[]'::jsonb);
  if p_deposit is null or p_deposit < 0 or p_deposit % 100 <> 0 then
    raise exception 'Enter the deposit in whole rupees' using errcode = '22023';
  end if;
  update public.id_documents set status = 'accepted'
  where tenancy_id = v.id and status = 'uploaded'
  returning id into v_doc;
  if v_doc is null then
    raise exception 'Their ID has not arrived yet' using errcode = '22023';
  end if;

  update public.tenancies set status = 'active' where id = v.id;
  update public.bed_assignments set status = 'active' where tenancy_id = v.id and status = 'reserved';
  insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by)
  values (v.org_id, v.id, v.join_date, p_monthly_rent, '[]'::jsonb, auth.uid());

  if p_deposit > 0 then
    insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
    values (v.org_id, v.property_id, v.id, 'deposit', v.join_date, auth.uid())
    returning id into v_invoice;
    insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
    values (v.org_id, v_invoice, v.id, 'deposit', 'Security deposit', p_deposit, auth.uid());
  end if;
  perform public.write_audit(v.org_id, 'tenancy.approved', 'tenancies', v.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Deposit held now includes the paid part of deposit bills (1.9).
-- ---------------------------------------------------------------------------
create or replace function public.deposit_held(p_tenancy_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select (coalesce((select sum(case when kind = 'received' then amount else -amount end)
                    from public.deposit_ledger where tenancy_id = p_tenancy_id), 0)
        + coalesce((select sum(paid_amount) from public.invoice_balances
                    where tenancy_id = p_tenancy_id and kind = 'deposit'), 0))::bigint;
$$;

create or replace function public.settle_move_out(
  p_tenancy_id uuid,
  p_deductions jsonb,
  p_refund_method text,
  p_refund_ref text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  d jsonb;
  v_text text;
  v_amount bigint;
  v_invoice uuid;
  v_deductions bigint := 0;
  v_held bigint;
  v_dues bigint;
  v_owed bigint;
  v_from bigint;
  v_refund bigint;
  v_ref text := nullif(upper(btrim(coalesce(p_refund_ref, ''))), '');
  v_method text := coalesce(p_refund_method, 'none');
  v_id uuid;
  v_today date := public.today_ist();
begin
  if v.move_out_date is null then
    raise exception 'Set their leaving date first' using errcode = '22023';
  end if;
  if v.move_out_date > v_today then
    raise exception 'Settle on or after their last day (%)', to_char(v.move_out_date, 'DD Mon') using errcode = '22023';
  end if;
  if exists (select 1 from public.settlements where tenancy_id = v.id) then
    raise exception 'This move-out is already settled' using errcode = '22023';
  end if;
  if exists (select 1 from public.payments where tenancy_id = v.id and status = 'pending') then
    raise exception 'Check their waiting payments first' using errcode = '22023';
  end if;
  if p_deductions is null or jsonb_typeof(p_deductions) <> 'array' or jsonb_array_length(p_deductions) > 10 then
    raise exception 'Up to 10 deductions' using errcode = '22023';
  end if;
  if v_ref is not null and length(v_ref) > 40 then
    raise exception 'The reference is too long' using errcode = '22023';
  end if;

  -- Itemized deductions become one bill due on the last day.
  for d in select * from jsonb_array_elements(p_deductions) loop
    v_text := btrim(coalesce(d ->> 'description', ''));
    v_amount := (d ->> 'amount')::bigint;
    if length(v_text) not between 1 and 120 then
      raise exception 'Say what each deduction is for' using errcode = '22023';
    end if;
    perform public.assert_whole_rupees(v_amount, 'each deduction');
    if v_invoice is null then
      insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
      values (v.org_id, v.property_id, v.id, 'one_off', v.move_out_date, auth.uid())
      returning id into v_invoice;
    end if;
    insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
    values (v.org_id, v_invoice, v.id, 'one_off', v_text, v_amount, auth.uid());
    v_deductions := v_deductions + v_amount;
  end loop;

  -- An unpaid (or part-paid) deposit bill is cancelled, not owed: credit what is outstanding.
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, cancels_line_id, created_by)
  select v.org_id, b.id, v.id, 'credit', 'Deposit not paid, cancelled at move-out', -b.outstanding, l.id, auth.uid()
  from public.invoice_balances b
  join public.invoice_lines l on l.invoice_id = b.id and l.kind = 'deposit'
  where b.tenancy_id = v.id and b.kind = 'deposit' and b.outstanding > 0
    and not exists (select 1 from public.invoice_lines c where c.cancels_line_id = l.id);

  v_held := greatest(public.deposit_held(v.id), 0);
  select coalesce(sum(l.amount), 0) - coalesce((select sum(p.amount) from public.payments p
                                                 where p.tenancy_id = v.id and p.status = 'confirmed'), 0)
    into v_owed
  from public.invoice_lines l where l.tenancy_id = v.id;
  v_owed := greatest(v_owed, 0);
  v_dues := greatest(v_owed - v_deductions, 0);
  v_from := least(v_held, v_owed);
  v_refund := v_held - v_from;

  if v_refund > 0 and v_method not in ('upi', 'cash', 'bank') then
    raise exception 'Say how you are giving back the deposit' using errcode = '22023';
  end if;
  if v_refund = 0 then
    v_method := 'none';
    v_ref := null;
  end if;

  if v_from > 0 then
    insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, note, status,
                                 recorded_by, recorded_role, decided_by, decided_at)
    values (v.org_id, v.property_id, v.id, v_from, 'deposit', v_today, 'From deposit at move-out', 'confirmed',
            auth.uid(), 'owner', auth.uid(), now());
    insert into public.deposit_ledger (org_id, property_id, tenancy_id, kind, amount, note, on_date, created_by)
    values (v.org_id, v.property_id, v.id, 'deduction', v_from, 'Used for dues at move-out', v_today, auth.uid());
  end if;
  if v_refund > 0 then
    insert into public.deposit_ledger (org_id, property_id, tenancy_id, kind, amount, note, on_date, created_by)
    values (v.org_id, v.property_id, v.id, 'refund', v_refund,
            'Given back by ' || v_method || coalesce(' ' || v_ref, ''), v_today, auth.uid());
  end if;

  insert into public.settlements (org_id, property_id, tenancy_id, held, dues, deductions, from_deposit,
                                  refund, still_owed, refund_method, refund_ref, deductions_invoice_id, settled_on, created_by)
  values (v.org_id, v.property_id, v.id, v_held, v_dues, v_owed - v_dues, v_from, v_refund, v_owed - v_from,
          v_method, v_ref, v_invoice, v_today, auth.uid())
  returning id into v_id;
  perform public.write_audit(v.org_id, 'tenancy.settled', 'settlements', v_id);
  return v_id;
end;
$$;

revoke execute on function public.id_upload_allowed(text) from public;
revoke execute on function public.id_view_allowed(text) from public;
grant execute on function public.id_upload_allowed(text) to anon, authenticated;
grant execute on function public.id_view_allowed(text) to authenticated;
revoke execute on function public.invite_for_token(text) from public, anon, authenticated;
revoke execute on function public.pending_tenancy_for_owner(uuid) from public, anon, authenticated;
revoke execute on function public.create_invite(uuid, date, bigint, bigint) from public, anon;
revoke execute on function public.revoke_invite(uuid) from public, anon;
revoke execute on function public.log_id_view(uuid) from public, anon;
revoke execute on function public.request_id_reupload(uuid, text) from public, anon;
revoke execute on function public.cancel_application(uuid) from public, anon;
revoke execute on function public.approve_tenancy(uuid, bigint, bigint) from public, anon;
revoke execute on function public.join_view(text) from public;
revoke execute on function public.submit_joining(text, text, text, text, public.id_doc_type, text, boolean) from public;
revoke execute on function public.id_upload_slot(text, public.id_doc_type) from public;
revoke execute on function public.mark_id_uploaded(text, uuid) from public;
grant execute on function public.create_invite(uuid, date, bigint, bigint) to authenticated;
grant execute on function public.revoke_invite(uuid) to authenticated;
grant execute on function public.log_id_view(uuid) to authenticated;
grant execute on function public.request_id_reupload(uuid, text) to authenticated;
grant execute on function public.cancel_application(uuid) to authenticated;
grant execute on function public.approve_tenancy(uuid, bigint, bigint) to authenticated;
grant execute on function public.join_view(text) to anon, authenticated;
grant execute on function public.submit_joining(text, text, text, text, public.id_doc_type, text, boolean) to anon, authenticated;
grant execute on function public.id_upload_slot(text, public.id_doc_type) to anon, authenticated;
grant execute on function public.mark_id_uploaded(text, uuid) to anon, authenticated;
