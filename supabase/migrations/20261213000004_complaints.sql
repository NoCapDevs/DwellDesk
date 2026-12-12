-- Complaints (roadmap 1.16). Spec: docs/specs/2026-12-13-complaints/spec.md

create type public.complaint_category as enum ('electrical', 'plumbing', 'cleaning', 'furniture', 'wifi', 'food', 'other');
create type public.complaint_status as enum ('open', 'in_progress', 'fixed');

create table public.complaints (
  id             uuid primary key default public.uuid_v7(),
  org_id         uuid not null,
  property_id    uuid not null,
  tenancy_id     uuid not null,
  category       public.complaint_category not null,
  note           text not null check (length(btrim(note)) between 1 and 500),
  status         public.complaint_status not null default 'open',
  raised_by_role text not null check (raised_by_role in ('tenant', 'warden', 'owner')),
  reopened       integer not null default 0,
  fixed_at       timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id),
  unique (org_id, id),
  check ((status = 'fixed') = (fixed_at is not null))
);
create index complaints_org_property_idx on public.complaints (org_id, property_id, status);
create index complaints_tenancy_idx on public.complaints (tenancy_id);

create table public.complaint_updates (
  id            uuid primary key default public.uuid_v7(),
  org_id        uuid not null,
  complaint_id  uuid not null,
  status        public.complaint_status not null,
  note          text check (note is null or length(note) <= 300),
  actor_role    text not null check (actor_role in ('tenant', 'warden', 'owner')),
  actor_id      uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  foreign key (org_id, complaint_id) references public.complaints (org_id, id)
);
create index complaint_updates_complaint_idx on public.complaint_updates (complaint_id);

create trigger complaints_touch before update on public.complaints
  for each row execute function public.touch_updated_at();

revoke all on public.complaints, public.complaint_updates from anon, authenticated;
grant select on public.complaints, public.complaint_updates to authenticated;
alter table public.complaints enable row level security;
alter table public.complaints force row level security;
alter table public.complaint_updates enable row level security;
alter table public.complaint_updates force row level security;
create policy complaints_select on public.complaints for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));
create policy complaint_updates_select on public.complaint_updates for select to authenticated
  using (exists (
    select 1 from public.complaints c
    where c.id = complaint_updates.complaint_id
      and c.property_id in (select public.auth_property_ids(c.org_id))
  ));

-- ---------------------------------------------------------------------------
create or replace function public.clean_complaint_note(p_note text, p_max integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_note, ''));
begin
  if length(v) = 0 then
    raise exception 'Say what is wrong' using errcode = '22023';
  end if;
  if length(v) > p_max then
    raise exception 'Keep it under % characters', p_max using errcode = '22023';
  end if;
  return v;
end;
$$;

create or replace function public.tenant_raise_complaint(p_token text, p_category public.complaint_category, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
  v_note text;
  v_id uuid;
begin
  if v.id is null then
    raise exception 'This link no longer works. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  if p_category is null then
    raise exception 'Pick what it is about' using errcode = '22023';
  end if;
  v_note := public.clean_complaint_note(p_note, 500);
  if (select count(*) from public.complaints where tenancy_id = v.id and status <> 'fixed') >= 5 then
    raise exception 'You already have 5 open complaints. Your PG is working on them.' using errcode = '22023';
  end if;
  insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
  values (v.org_id, v.property_id, v.id, p_category, v_note, 'tenant')
  returning id into v_id;
  insert into public.complaint_updates (org_id, complaint_id, status, actor_role)
  values (v.org_id, v_id, 'open', 'tenant');
  return v_id;
end;
$$;

create or replace function public.tenant_reopen_complaint(p_token text, p_complaint_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
  c public.complaints;
  v_note text;
begin
  if v.id is null then
    raise exception 'This link no longer works. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  select * into c from public.complaints where id = p_complaint_id and tenancy_id = v.id for update;
  if c.id is null then
    raise exception 'Complaint not found' using errcode = 'P0002';
  end if;
  if c.status <> 'fixed' then
    raise exception 'This complaint is still open' using errcode = '22023';
  end if;
  if c.fixed_at < now() - interval '3 days' then
    raise exception 'It was fixed more than 3 days ago. Please raise a new complaint.' using errcode = '22023';
  end if;
  v_note := public.clean_complaint_note(p_note, 300);
  update public.complaints set status = 'open', fixed_at = null, reopened = reopened + 1 where id = c.id;
  insert into public.complaint_updates (org_id, complaint_id, status, note, actor_role)
  values (c.org_id, c.id, 'open', v_note, 'tenant');
end;
$$;

create or replace function public.staff_raise_complaint(p_tenancy_id uuid, p_category public.complaint_category, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies;
  v_role text;
  v_note text;
  v_id uuid;
begin
  select * into v from public.tenancies where id = p_tenancy_id and status <> 'cancelled';
  if v.id is null or v.property_id not in (select public.auth_property_ids(v.org_id)) then
    raise exception 'Tenant not found' using errcode = 'P0002';
  end if;
  v_role := case when public.auth_is_owner(v.org_id) then 'owner' else 'warden' end;
  if p_category is null then
    raise exception 'Pick what it is about' using errcode = '22023';
  end if;
  v_note := public.clean_complaint_note(p_note, 500);
  insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
  values (v.org_id, v.property_id, v.id, p_category, v_note, v_role)
  returning id into v_id;
  insert into public.complaint_updates (org_id, complaint_id, status, actor_role, actor_id)
  values (v.org_id, v_id, 'open', v_role, auth.uid());
  return v_id;
end;
$$;

create or replace function public.update_complaint(p_complaint_id uuid, p_status public.complaint_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.complaints;
  v_role text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into c from public.complaints where id = p_complaint_id for update;
  if c.id is null or c.property_id not in (select public.auth_property_ids(c.org_id)) then
    raise exception 'Complaint not found' using errcode = 'P0002';
  end if;
  v_role := case when public.auth_is_owner(c.org_id) then 'owner' else 'warden' end;
  if p_status is null or p_status = c.status then
    raise exception 'Nothing changed' using errcode = '22023';
  end if;
  if p_status = 'fixed' and v_note is null then
    raise exception 'Say what was done' using errcode = '22023';
  end if;
  if v_note is not null and length(v_note) > 300 then
    raise exception 'Keep it under 300 characters' using errcode = '22023';
  end if;
  update public.complaints
     set status = p_status, fixed_at = case when p_status = 'fixed' then now() end
   where id = c.id;
  insert into public.complaint_updates (org_id, complaint_id, status, note, actor_role, actor_id)
  values (c.org_id, c.id, p_status, v_note, v_role, auth.uid());
end;
$$;

-- Tenant page: their complaints (latest 10) with the latest staff note.
create or replace function public.tenant_complaints(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
begin
  if v.id is null then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(x order by x.created_at desc)
    from (
      select c.id, c.category, c.note, c.status, c.created_at, c.fixed_at,
             (c.status = 'fixed' and c.fixed_at >= now() - interval '3 days') as can_reopen,
             (select u.note from public.complaint_updates u
              where u.complaint_id = c.id and u.actor_role <> 'tenant' and u.note is not null
              order by u.created_at desc limit 1) as staff_note
      from public.complaints c where c.tenancy_id = v.id
      order by c.created_at desc limit 10
    ) x), '[]'::jsonb);
end;
$$;

revoke execute on function public.clean_complaint_note(text, integer) from public, anon, authenticated;
revoke execute on function public.tenant_raise_complaint(text, public.complaint_category, text) from public;
revoke execute on function public.tenant_reopen_complaint(text, uuid, text) from public;
revoke execute on function public.tenant_complaints(text) from public;
revoke execute on function public.staff_raise_complaint(uuid, public.complaint_category, text) from public, anon;
revoke execute on function public.update_complaint(uuid, public.complaint_status, text) from public, anon;
grant execute on function public.tenant_raise_complaint(text, public.complaint_category, text) to anon, authenticated;
grant execute on function public.tenant_reopen_complaint(text, uuid, text) to anon, authenticated;
grant execute on function public.tenant_complaints(text) to anon, authenticated;
grant execute on function public.staff_raise_complaint(uuid, public.complaint_category, text) to authenticated;
grant execute on function public.update_complaint(uuid, public.complaint_status, text) to authenticated;
