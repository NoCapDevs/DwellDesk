-- DwellDesk baseline: identity, orgs, memberships, properties, audit log.
-- Spec: docs/specs/2026-12-09-staff-auth-orgs/spec.md
-- Rules: RLS enabled + forced on every org table, default deny. Forward-only.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- UUID v7 (time-ordered) — Postgres < 18 has no built-in.
-- ---------------------------------------------------------------------------
create or replace function public.uuid_v7()
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  ts_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  bytes bytea := extensions.gen_random_bytes(16);
begin
  bytes := set_byte(bytes, 0, ((ts_ms >> 40) & 255)::int);
  bytes := set_byte(bytes, 1, ((ts_ms >> 32) & 255)::int);
  bytes := set_byte(bytes, 2, ((ts_ms >> 24) & 255)::int);
  bytes := set_byte(bytes, 3, ((ts_ms >> 16) & 255)::int);
  bytes := set_byte(bytes, 4, ((ts_ms >> 8) & 255)::int);
  bytes := set_byte(bytes, 5, (ts_ms & 255)::int);
  bytes := set_byte(bytes, 6, ((get_byte(bytes, 6) & 15) | 112)); -- version 7
  bytes := set_byte(bytes, 8, ((get_byte(bytes, 8) & 63) | 128)); -- RFC 4122 variant
  return encode(bytes, 'hex')::uuid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.organizations (
  id          uuid primary key default public.uuid_v7(),
  name        text not null check (length(btrim(name)) between 1 and 120),
  created_by  uuid not null references auth.users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text check (full_name is null or length(btrim(full_name)) between 1 and 120),
  phone       text check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create type public.membership_role as enum ('owner', 'warden');
create type public.membership_status as enum ('active', 'revoked');

create table public.memberships (
  id          uuid primary key default public.uuid_v7(),
  org_id      uuid not null references public.organizations (id),
  user_id     uuid not null references auth.users (id),
  role        public.membership_role not null,
  status      public.membership_status not null default 'active',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id) where status = 'active';

create table public.properties (
  id          uuid primary key default public.uuid_v7(),
  org_id      uuid not null references public.organizations (id),
  name        text not null check (length(btrim(name)) between 1 and 120),
  city        text not null check (length(btrim(city)) between 1 and 80),
  address     text check (address is null or length(address) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, id)
);
create index properties_org_idx on public.properties (org_id);

create table public.membership_properties (
  org_id         uuid not null,
  membership_id  uuid not null references public.memberships (id),
  property_id    uuid not null,
  created_at     timestamptz not null default now(),
  primary key (org_id, membership_id, property_id),
  -- property must belong to the same org as the membership
  foreign key (org_id, property_id) references public.properties (org_id, id)
);

-- Audit log: append-only, partitioned monthly. Written only by security-definer functions
-- in the same transaction as the action it records. Never contains personal data values.
create table public.audit_log (
  id          uuid not null default public.uuid_v7(),
  org_id      uuid not null,
  actor_id    uuid,
  action      text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity      text not null,
  entity_id   uuid,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  primary key (org_id, created_at, id)
) partition by range (created_at);

create table public.audit_log_default partition of public.audit_log default;

create or replace function public.ensure_audit_partition(p_month date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  start_at date := date_trunc('month', p_month)::date;
  end_at   date := (date_trunc('month', p_month) + interval '1 month')::date;
  part     text := format('audit_log_%s', to_char(start_at, 'YYYY_MM'));
begin
  if to_regclass(format('public.%I', part)) is null then
    execute format(
      'create table public.%I partition of public.audit_log for values from (%L) to (%L)',
      part, start_at, end_at
    );
    execute format('alter table public.%I enable row level security', part);
    execute format('alter table public.%I force row level security', part);
    execute format('revoke all on public.%I from anon, authenticated', part);
  end if;
end;
$$;

select public.ensure_audit_partition(m::date)
from generate_series('2026-12-01'::date, '2027-12-01'::date, interval '1 month') as m;

-- ---------------------------------------------------------------------------
-- Helpers (security definer so RLS policies can call them without recursion)
-- ---------------------------------------------------------------------------
create or replace function public.auth_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id
  from public.memberships m
  where m.user_id = auth.uid() and m.status = 'active'
$$;

create or replace function public.auth_is_owner(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = auth.uid() and m.org_id = p_org_id
      and m.status = 'active' and m.role = 'owner'
  )
$$;

create or replace function public.auth_property_ids(p_org_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.properties p
  join public.memberships m
    on m.org_id = p.org_id and m.user_id = auth.uid() and m.status = 'active'
  where p.org_id = p_org_id
    and (
      m.role = 'owner'
      or exists (
        select 1 from public.membership_properties mp
        where mp.membership_id = m.id and mp.property_id = p.id
      )
    )
$$;

create or replace function public.write_audit(
  p_org_id uuid,
  p_action text,
  p_entity text,
  p_entity_id uuid,
  p_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (org_id, actor_id, action, entity, entity_id, details)
  values (p_org_id, auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb))
$$;

-- The only way to create an org: org + owner membership + audit, one transaction.
create or replace function public.create_organization(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org  uuid;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.organizations (name, created_by) values (btrim(p_name), v_user)
  returning id into v_org;
  insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'owner');
  perform public.write_audit(v_org, 'org.created', 'organizations', v_org);
  return v_org;
end;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger organizations_touch before update on public.organizations
  for each row execute function public.touch_updated_at();
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger memberships_touch before update on public.memberships
  for each row execute function public.touch_updated_at();
create trigger properties_touch before update on public.properties
  for each row execute function public.touch_updated_at();

-- New auth user → profile row (phone copied from auth, normalised to +91 form when possible).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, phone)
  values (
    new.id,
    case when new.phone ~ '^\+?91[6-9][0-9]{9}$' then '+' || ltrim(new.phone, '+') else null end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Grants: default deny, then grant only what policies need.
-- ---------------------------------------------------------------------------
revoke all on public.organizations, public.profiles, public.memberships, public.properties,
  public.membership_properties, public.audit_log, public.audit_log_default from anon, authenticated;

grant select, update (name) on public.organizations to authenticated;
grant select, update (full_name) on public.profiles to authenticated;
grant select on public.memberships to authenticated;
grant select, insert, update (name, city, address) on public.properties to authenticated;
grant select, insert, delete on public.membership_properties to authenticated;
grant select on public.audit_log to authenticated;

revoke execute on function public.write_audit(uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.ensure_audit_partition(date) from public, anon, authenticated;
revoke execute on function public.create_organization(text) from public, anon;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.create_organization(text) to authenticated;
revoke execute on function public.auth_org_ids() from anon;
revoke execute on function public.auth_is_owner(uuid) from anon;
revoke execute on function public.auth_property_ids(uuid) from anon;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.organizations force row level security;
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.memberships enable row level security;
alter table public.memberships force row level security;
alter table public.properties enable row level security;
alter table public.properties force row level security;
alter table public.membership_properties enable row level security;
alter table public.membership_properties force row level security;
alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;
alter table public.audit_log_default enable row level security;
alter table public.audit_log_default force row level security;

create policy organizations_select on public.organizations for select to authenticated
  using (id in (select public.auth_org_ids()));
create policy organizations_update on public.organizations for update to authenticated
  using (public.auth_is_owner(id)) with check (public.auth_is_owner(id));

create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or id in (
      select m.user_id from public.memberships m
      where m.org_id in (select public.auth_org_ids())
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy memberships_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.auth_is_owner(org_id));

create policy properties_select on public.properties for select to authenticated
  using (id in (select public.auth_property_ids(org_id)));
create policy properties_insert on public.properties for insert to authenticated
  with check (public.auth_is_owner(org_id));
create policy properties_update on public.properties for update to authenticated
  using (public.auth_is_owner(org_id)) with check (public.auth_is_owner(org_id));

create policy membership_properties_select on public.membership_properties for select to authenticated
  using (
    public.auth_is_owner(org_id)
    or membership_id in (select m.id from public.memberships m where m.user_id = auth.uid())
  );
create policy membership_properties_insert on public.membership_properties for insert to authenticated
  with check (public.auth_is_owner(org_id));
create policy membership_properties_delete on public.membership_properties for delete to authenticated
  using (public.auth_is_owner(org_id));

create policy audit_log_select on public.audit_log for select to authenticated
  using (public.auth_is_owner(org_id));
