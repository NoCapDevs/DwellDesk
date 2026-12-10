-- Property setup (roadmap 1.3). Spec: docs/specs/2026-12-10-property-setup/spec.md
-- Money settings live in property_settings (owner-only) so wardens can never read the UPI ID
-- or late-fee rule; floors/rooms/beds are readable by wardens of assigned properties.

create type public.billing_mode as enum ('calendar', 'anniversary');
create type public.late_fee_kind as enum ('none', 'flat', 'per_day');

create table public.property_settings (
  property_id          uuid primary key,
  org_id               uuid not null,
  upi_id               text check (upi_id is null or upi_id ~ '^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9]{1,63}$'),
  payee_name           text check (payee_name is null or length(btrim(payee_name)) between 1 and 80),
  billing_mode         public.billing_mode,           -- null until the owner chooses
  due_day              smallint not null default 5 check (due_day between 1 and 31),
  notice_days          smallint not null default 30 check (notice_days between 0 and 180),
  lock_in_months       smallint not null default 0 check (lock_in_months between 0 and 24),
  late_fee_kind        public.late_fee_kind not null default 'none',
  late_fee_amount      bigint not null default 0 check (late_fee_amount >= 0 and late_fee_amount % 100 = 0),
  late_fee_grace_days  smallint not null default 0 check (late_fee_grace_days between 0 and 31),
  late_fee_cap         bigint check (late_fee_cap is null or (late_fee_cap > 0 and late_fee_cap % 100 = 0)),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  check (late_fee_kind = 'none' or late_fee_amount > 0),
  check (late_fee_kind = 'per_day' or late_fee_cap is null)
);
create index property_settings_org_idx on public.property_settings (org_id);

alter table public.properties add constraint properties_org_name_unique unique (org_id, name);

create table public.floors (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  name         text not null check (length(btrim(name)) between 1 and 40),
  sort         integer not null default 0,
  created_at   timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  unique (property_id, name),
  unique (org_id, property_id, id)
);
create index floors_org_property_idx on public.floors (org_id, property_id);

create table public.rooms (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  floor_id     uuid not null,
  name         text not null check (length(btrim(name)) between 1 and 20),
  sort         integer not null default 0,
  created_at   timestamptz not null default now(),
  foreign key (org_id, property_id, floor_id) references public.floors (org_id, property_id, id),
  unique (property_id, name),
  unique (org_id, property_id, id)
);
create index rooms_org_property_idx on public.rooms (org_id, property_id);

create table public.beds (
  id              uuid primary key default public.uuid_v7(),
  org_id          uuid not null,
  property_id     uuid not null,
  room_id         uuid not null,
  label           text not null check (length(btrim(label)) between 1 and 10),
  blocked         boolean not null default false,
  blocked_reason  text check (blocked_reason is null or length(blocked_reason) <= 200),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (org_id, property_id, room_id) references public.rooms (org_id, property_id, id),
  unique (room_id, label)
);
create index beds_org_property_idx on public.beds (org_id, property_id);

create trigger property_settings_touch before update on public.property_settings
  for each row execute function public.touch_updated_at();
create trigger beds_touch before update on public.beds
  for each row execute function public.touch_updated_at();

-- Every property has a settings row.
insert into public.property_settings (property_id, org_id) select id, org_id from public.properties;

-- ---------------------------------------------------------------------------
-- Grants + RLS
-- ---------------------------------------------------------------------------
revoke all on public.property_settings, public.floors, public.rooms, public.beds from anon, authenticated;
grant select, update (upi_id, payee_name, billing_mode, due_day, notice_days, lock_in_months,
  late_fee_kind, late_fee_amount, late_fee_grace_days, late_fee_cap)
  on public.property_settings to authenticated;
grant select, insert, update (name, sort), delete on public.floors to authenticated;
grant select, insert, update (name, sort, floor_id), delete on public.rooms to authenticated;
grant select, insert, update (label, blocked, blocked_reason), delete on public.beds to authenticated;
-- Direct property inserts go through create_property() so settings always exist.
revoke insert on public.properties from authenticated;

alter table public.property_settings enable row level security;
alter table public.property_settings force row level security;
alter table public.floors enable row level security;
alter table public.floors force row level security;
alter table public.rooms enable row level security;
alter table public.rooms force row level security;
alter table public.beds enable row level security;
alter table public.beds force row level security;

create policy property_settings_select on public.property_settings for select to authenticated
  using (public.auth_is_owner(org_id));
create policy property_settings_update on public.property_settings for update to authenticated
  using (public.auth_is_owner(org_id)) with check (public.auth_is_owner(org_id));

do $$
declare t text;
begin
  foreach t in array array['floors', 'rooms', 'beds'] loop
    execute format(
      'create policy %1$s_select on public.%1$s for select to authenticated
         using (property_id in (select public.auth_property_ids(org_id)))', t);
    execute format(
      'create policy %1$s_insert on public.%1$s for insert to authenticated
         with check (public.auth_is_owner(org_id))', t);
    execute format(
      'create policy %1$s_update on public.%1$s for update to authenticated
         using (public.auth_is_owner(org_id)) with check (public.auth_is_owner(org_id))', t);
    execute format(
      'create policy %1$s_delete on public.%1$s for delete to authenticated
         using (public.auth_is_owner(org_id))', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------
create or replace function public.create_property(
  p_org_id uuid, p_name text, p_city text, p_address text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.require_owner(p_org_id);
  insert into public.properties (org_id, name, city, address)
  values (p_org_id, btrim(p_name), btrim(p_city), nullif(btrim(p_address), ''))
  returning id into v_id;
  insert into public.property_settings (property_id, org_id) values (v_id, p_org_id);
  perform public.write_audit(p_org_id, 'property.created', 'properties', v_id);
  return v_id;
end;
$$;

-- Bulk add rooms + beds to one floor, all-or-nothing. Existing rooms are skipped.
-- p_rooms: [{"name": "101", "beds": 3}, ...]
create or replace function public.add_rooms_bulk(p_property_id uuid, p_floor_name text, p_rooms jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid;
  v_floor    uuid;
  v_room     uuid;
  v_item     jsonb;
  v_name     text;
  v_beds     integer;
  v_sort     integer;
  v_added    integer := 0;
  v_beds_add integer := 0;
  v_skipped  text[] := '{}';
  v_labels   text[] := array['A','B','C','D','E','F','G','H','I','J','K','L'];
begin
  select org_id into v_org from public.properties where id = p_property_id;
  if v_org is null then
    raise exception 'Building not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_org);
  if jsonb_typeof(p_rooms) <> 'array' or jsonb_array_length(p_rooms) = 0 then
    raise exception 'Add at least one room' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rooms) > 200 then
    raise exception 'Add at most 200 rooms at a time' using errcode = '22023';
  end if;

  select id into v_floor from public.floors where property_id = p_property_id and name = btrim(p_floor_name);
  if v_floor is null then
    insert into public.floors (org_id, property_id, name, sort)
    values (v_org, p_property_id, btrim(p_floor_name),
      coalesce((select max(sort) + 1 from public.floors where property_id = p_property_id), 0))
    returning id into v_floor;
  end if;

  select coalesce(max(sort) + 1, 0) into v_sort from public.rooms where floor_id = v_floor;

  for v_item in select * from jsonb_array_elements(p_rooms) loop
    v_name := btrim(v_item ->> 'name');
    v_beds := (v_item ->> 'beds')::integer;
    if v_name is null or v_name = '' then
      raise exception 'Every room needs a number' using errcode = '22023';
    end if;
    if v_beds is null or v_beds < 1 or v_beds > 12 then
      raise exception 'Beds per room must be 1 to 12' using errcode = '22023';
    end if;
    if exists (select 1 from public.rooms where property_id = p_property_id and name = v_name) then
      v_skipped := v_skipped || v_name;
      continue;
    end if;
    insert into public.rooms (org_id, property_id, floor_id, name, sort)
    values (v_org, p_property_id, v_floor, v_name, v_sort)
    returning id into v_room;
    v_sort := v_sort + 1;
    insert into public.beds (org_id, property_id, room_id, label)
    select v_org, p_property_id, v_room, v_labels[i] from generate_series(1, v_beds) as i;
    v_added := v_added + 1;
    v_beds_add := v_beds_add + v_beds;
  end loop;

  perform public.write_audit(v_org, 'property.rooms_added', 'properties', p_property_id,
    jsonb_build_object('rooms', v_added, 'beds', v_beds_add));
  return jsonb_build_object('rooms_added', v_added, 'beds_added', v_beds_add, 'rooms_skipped', to_jsonb(v_skipped));
end;
$$;

revoke execute on function public.create_property(uuid, text, text, text) from public, anon;
revoke execute on function public.add_rooms_bulk(uuid, text, jsonb) from public, anon;
grant execute on function public.create_property(uuid, text, text, text) to authenticated;
grant execute on function public.add_rooms_bulk(uuid, text, jsonb) to authenticated;
