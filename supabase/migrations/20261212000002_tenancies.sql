-- Tenants, tenancies, bed assignments, tenancy terms (roadmap 1.5) and bed status (1.4).
-- Specs: docs/specs/2026-12-12-tenancies/spec.md, docs/specs/2026-12-12-bed-board/spec.md

create extension if not exists btree_gist with schema extensions;

create type public.tenancy_status as enum ('pending', 'active', 'cancelled');
create type public.assignment_status as enum ('reserved', 'active', 'cancelled');

-- Business "today" (domain rule 12).
create or replace function public.today_ist()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

alter table public.beds add constraint beds_org_property_id_unique unique (org_id, property_id, id);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.tenants (
  id          uuid primary key default public.uuid_v7(),
  org_id      uuid not null references public.organizations (id),
  full_name   text not null check (length(btrim(full_name)) between 1 and 120),
  phone       text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  email       text check (email is null or public.is_valid_email(email)),
  created_by  uuid not null references auth.users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, phone),
  unique (org_id, id)
);

create table public.tenancies (
  id             uuid primary key default public.uuid_v7(),
  org_id         uuid not null,
  property_id    uuid not null,
  tenant_id      uuid not null,
  status         public.tenancy_status not null default 'active',
  join_date      date not null,
  move_out_date  date check (move_out_date is null or move_out_date >= join_date),
  created_by     uuid not null references auth.users (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  foreign key (org_id, tenant_id) references public.tenants (org_id, id),
  unique (org_id, property_id, id),
  unique (org_id, id)
);
create index tenancies_org_property_idx on public.tenancies (org_id, property_id);
create index tenancies_tenant_idx on public.tenancies (tenant_id);

create table public.bed_assignments (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  bed_id       uuid not null,
  tenancy_id   uuid not null,
  status       public.assignment_status not null default 'active',
  from_date    date not null,
  to_date      date check (to_date is null or to_date >= from_date),
  -- Inclusive dates; open-ended while staying.
  period       daterange generated always as (daterange(from_date, to_date, '[]')) stored,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (org_id, property_id, bed_id) references public.beds (org_id, property_id, id),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id),
  -- Domain rule 4: a bed can't have overlapping stays.
  constraint bed_assignments_no_overlap exclude using gist (bed_id with =, period with &&)
    where (status <> 'cancelled')
);
create index bed_assignments_tenancy_idx on public.bed_assignments (tenancy_id);
create index bed_assignments_org_property_idx on public.bed_assignments (org_id, property_id);

create table public.tenancy_terms (
  id              uuid primary key default public.uuid_v7(),
  org_id          uuid not null,
  tenancy_id      uuid not null,
  effective_from  date not null,
  monthly_rent    bigint not null check (monthly_rent > 0 and monthly_rent % 100 = 0),
  add_ons         jsonb not null default '[]'::jsonb check (jsonb_typeof(add_ons) = 'array'),
  created_by      uuid not null references auth.users (id),
  created_at      timestamptz not null default now(),
  foreign key (org_id, tenancy_id) references public.tenancies (org_id, id),
  unique (tenancy_id, effective_from)
);

create trigger tenants_touch before update on public.tenants
  for each row execute function public.touch_updated_at();
create trigger tenancies_touch before update on public.tenancies
  for each row execute function public.touch_updated_at();
create trigger bed_assignments_touch before update on public.bed_assignments
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Grants and RLS: read only; every write goes through the functions below.
-- ---------------------------------------------------------------------------
revoke all on public.tenants, public.tenancies, public.bed_assignments, public.tenancy_terms
  from anon, authenticated;
grant select on public.tenants, public.tenancies, public.bed_assignments, public.tenancy_terms
  to authenticated;

alter table public.tenants enable row level security;
alter table public.tenants force row level security;
alter table public.tenancies enable row level security;
alter table public.tenancies force row level security;
alter table public.bed_assignments enable row level security;
alter table public.bed_assignments force row level security;
alter table public.tenancy_terms enable row level security;
alter table public.tenancy_terms force row level security;

create policy tenancies_select on public.tenancies for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));
create policy bed_assignments_select on public.bed_assignments for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));
-- Wardens see tenants who stay (or stayed) in their buildings.
create policy tenants_select on public.tenants for select to authenticated
  using (
    public.auth_is_owner(org_id)
    or exists (
      select 1 from public.tenancies t
      where t.tenant_id = tenants.id
        and t.property_id in (select public.auth_property_ids(tenants.org_id))
    )
  );
-- Money: owner only (domain rule 2).
create policy tenancy_terms_select on public.tenancy_terms for select to authenticated
  using (public.auth_is_owner(org_id));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.assert_rent(p_monthly_rent bigint, p_add_ons jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb;
begin
  if p_monthly_rent is null or p_monthly_rent <= 0 or p_monthly_rent % 100 <> 0 then
    raise exception 'Enter the monthly rent in whole rupees' using errcode = '22023';
  end if;
  if p_add_ons is null or jsonb_typeof(p_add_ons) <> 'array' then
    raise exception 'Add-ons are not valid' using errcode = '22023';
  end if;
  for v in select * from jsonb_array_elements(p_add_ons) loop
    if jsonb_typeof(v -> 'monthly_amount') <> 'number'
       or (v ->> 'monthly_amount')::numeric <= 0
       or (v ->> 'monthly_amount')::numeric % 100 <> 0
       or coalesce(length(btrim(v ->> 'code')), 0) = 0
       or coalesce(length(btrim(v ->> 'label')), 0) = 0 then
      raise exception 'Add-ons are not valid' using errcode = '22023';
    end if;
  end loop;
end;
$$;

create or replace function public.tenancy_for_owner(p_tenancy_id uuid)
returns public.tenancies
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.tenancies;
begin
  select * into v from public.tenancies where id = p_tenancy_id and status <> 'cancelled';
  if v.id is null then
    raise exception 'Tenant not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v.org_id);
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Owner actions
-- ---------------------------------------------------------------------------
create or replace function public.add_tenant(
  p_bed_id uuid,
  p_full_name text,
  p_phone text,
  p_email text,
  p_join_date date,
  p_monthly_rent bigint,
  p_add_ons jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bed public.beds;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_tenant uuid;
  v_tenancy uuid;
begin
  select * into v_bed from public.beds where id = p_bed_id;
  if v_bed.id is null then
    raise exception 'Bed not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_bed.org_id);
  if v_bed.blocked then
    raise exception 'This bed is blocked' using errcode = '22023';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'Enter the tenant''s name' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  end if;
  if v_email is not null and not public.is_valid_email(v_email) then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if p_join_date is null then
    raise exception 'Enter the joining date' using errcode = '22023';
  end if;
  perform public.assert_rent(p_monthly_rent, p_add_ons);

  insert into public.tenants (org_id, full_name, phone, email, created_by)
  values (v_bed.org_id, v_name, p_phone, v_email, auth.uid())
  on conflict (org_id, phone) do update
    set full_name = excluded.full_name, email = coalesce(excluded.email, public.tenants.email)
  returning id into v_tenant;

  if exists (
    select 1 from public.tenancies t
    where t.tenant_id = v_tenant and t.status <> 'cancelled'
      and (t.move_out_date is null or t.move_out_date >= p_join_date)
  ) then
    raise exception 'This person already has a bed' using errcode = '23505';
  end if;

  insert into public.tenancies (org_id, property_id, tenant_id, join_date, created_by)
  values (v_bed.org_id, v_bed.property_id, v_tenant, p_join_date, auth.uid())
  returning id into v_tenancy;

  begin
    insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date)
    values (v_bed.org_id, v_bed.property_id, v_bed.id, v_tenancy, p_join_date);
  exception when exclusion_violation then
    raise exception 'This bed is taken for those dates' using errcode = '23P01';
  end;

  insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by)
  values (v_bed.org_id, v_tenancy, p_join_date, p_monthly_rent, p_add_ons, auth.uid());

  perform public.write_audit(v_bed.org_id, 'tenancy.added', 'tenancies', v_tenancy);
  return v_tenancy;
end;
$$;

create or replace function public.change_rent(
  p_tenancy_id uuid,
  p_effective_from date,
  p_monthly_rent bigint,
  p_add_ons jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  v_latest date;
  v_id uuid;
begin
  perform public.assert_rent(p_monthly_rent, p_add_ons);
  select max(effective_from) into v_latest from public.tenancy_terms where tenancy_id = v.id;
  if p_effective_from is null or p_effective_from <= coalesce(v_latest, v.join_date - 1) then
    raise exception 'The new rent must start after the current one (%)', to_char(v_latest, 'DD Mon YYYY')
      using errcode = '22023';
  end if;
  if v.move_out_date is not null and p_effective_from > v.move_out_date then
    raise exception 'The new rent starts after they leave' using errcode = '22023';
  end if;
  insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by)
  values (v.org_id, v.id, p_effective_from, p_monthly_rent, p_add_ons, auth.uid())
  returning id into v_id;
  perform public.write_audit(v.org_id, 'tenancy.rent_changed', 'tenancies', v.id);
  return v_id;
end;
$$;

create or replace function public.move_tenant(p_tenancy_id uuid, p_new_bed_id uuid, p_from date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  v_bed public.beds;
  v_cur public.bed_assignments;
  v_id uuid;
begin
  select * into v_bed from public.beds where id = p_new_bed_id and org_id = v.org_id;
  if v_bed.id is null or v_bed.property_id <> v.property_id then
    raise exception 'Pick a bed in the same building' using errcode = 'P0002';
  end if;
  if v_bed.blocked then
    raise exception 'This bed is blocked' using errcode = '22023';
  end if;
  select * into v_cur from public.bed_assignments
  where tenancy_id = v.id and status <> 'cancelled'
  order by from_date desc limit 1;
  if v_cur.bed_id = v_bed.id then
    raise exception 'They are already in this bed' using errcode = '22023';
  end if;
  if p_from is null or p_from <= v_cur.from_date
     or (v_cur.to_date is not null and p_from > v_cur.to_date) then
    raise exception 'Pick a move date during their current stay' using errcode = '22023';
  end if;

  update public.bed_assignments set to_date = p_from - 1 where id = v_cur.id;
  begin
    insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date, to_date)
    values (v.org_id, v.property_id, v_bed.id, v.id, p_from, v_cur.to_date)
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'This bed is taken for those dates' using errcode = '23P01';
  end;
  perform public.write_audit(v.org_id, 'tenancy.moved', 'tenancies', v.id);
  return v_id;
end;
$$;

-- Planned or actual leaving date (null cancels it). Settlement comes in roadmap 1.17.
create or replace function public.set_move_out(p_tenancy_id uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  v_cur public.bed_assignments;
begin
  select * into v_cur from public.bed_assignments
  where tenancy_id = v.id and status <> 'cancelled'
  order by from_date desc limit 1;
  if p_date is not null and p_date < v_cur.from_date then
    raise exception 'The leaving date is before they moved into this bed' using errcode = '22023';
  end if;
  update public.tenancies set move_out_date = p_date where id = v.id;
  begin
    update public.bed_assignments set to_date = p_date where id = v_cur.id;
  exception when exclusion_violation then
    raise exception 'Someone else is joining this bed; pick a date before they join'
      using errcode = '23P01';
  end;
  perform public.write_audit(v.org_id, 'tenancy.move_out_set', 'tenancies', v.id,
    jsonb_build_object('cleared', p_date is null));
end;
$$;

-- ---------------------------------------------------------------------------
-- Bed status (domain rule 4: derived, never stored). No money here.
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
  where a.bed_id = b.id and a.status <> 'cancelled' and a.period @> public.today_ist()
  limit 1
) cur on true
left join public.tenancies cur_tenancy on cur_tenancy.id = cur.tenancy_id
left join public.tenants cur_tenant on cur_tenant.id = cur_tenancy.tenant_id
left join lateral (
  select a.* from public.bed_assignments a
  where a.bed_id = b.id and a.status <> 'cancelled' and a.from_date > public.today_ist()
  order by a.from_date
  limit 1
) nxt on true
left join public.tenancies nxt_tenancy on nxt_tenancy.id = nxt.tenancy_id
left join public.tenants nxt_tenant on nxt_tenant.id = nxt_tenancy.tenant_id;

revoke all on public.bed_status from anon, authenticated;
grant select on public.bed_status to authenticated;

-- ---------------------------------------------------------------------------
-- Function grants
-- ---------------------------------------------------------------------------
revoke execute on function public.assert_rent(bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.tenancy_for_owner(uuid) from public, anon, authenticated;
revoke execute on function public.add_tenant(uuid, text, text, text, date, bigint, jsonb) from public, anon;
revoke execute on function public.change_rent(uuid, date, bigint, jsonb) from public, anon;
revoke execute on function public.move_tenant(uuid, uuid, date) from public, anon;
revoke execute on function public.set_move_out(uuid, date) from public, anon;
grant execute on function public.add_tenant(uuid, text, text, text, date, bigint, jsonb) to authenticated;
grant execute on function public.change_rent(uuid, date, bigint, jsonb) to authenticated;
grant execute on function public.move_tenant(uuid, uuid, date) to authenticated;
grant execute on function public.set_move_out(uuid, date) to authenticated;
