-- Setup in five steps and go-live (roadmap 1.3; room_amenities from 1.5).
-- Spec: docs/specs/2026-12-19-setup-wizard/spec.md

create type public.pg_type as enum ('boys', 'girls', 'coliving', 'hostel');

alter table public.properties
  add column pg_type public.pg_type,
  add column self_managed boolean not null default false,
  add column setup_step smallint not null default 1 check (setup_step between 1 and 5),
  add column live_at timestamptz;

-- Every PG that exists today is already in use.
update public.properties set live_at = created_at, setup_step = 5 where live_at is null;

alter table public.property_settings
  add column deposit_months smallint not null default 2 check (deposit_months between 0 and 3);
grant update (deposit_months) on public.property_settings to authenticated;
grant update (area, pg_type) on public.properties to authenticated;

-- ---------------------------------------------------------------------------
-- Standard rent per bed, by room size. A rate (wardens prefill links with it), not a total.
-- ---------------------------------------------------------------------------
create table public.standard_rents (
  org_id         uuid not null,
  property_id    uuid not null,
  beds_per_room  smallint not null check (beds_per_room between 1 and 12),
  rent           bigint not null check (rent > 0 and rent % 100 = 0 and rent <= 100000000),
  updated_at     timestamptz not null default now(),
  primary key (property_id, beds_per_room),
  foreign key (org_id, property_id) references public.properties (org_id, id)
);
create index standard_rents_org_idx on public.standard_rents (org_id);

create table public.room_amenities (
  org_id       uuid not null,
  property_id  uuid not null,
  room_id      uuid not null,
  amenity      text not null check (amenity in
    ('AC', 'Attached bathroom', 'Balcony', 'Wardrobe', 'Study table', 'Geyser', 'Window')),
  created_at   timestamptz not null default now(),
  primary key (room_id, amenity),
  foreign key (org_id, property_id, room_id) references public.rooms (org_id, property_id, id)
    on delete cascade
);
create index room_amenities_property_idx on public.room_amenities (org_id, property_id);

revoke all on public.standard_rents, public.room_amenities from anon, authenticated;
grant select on public.standard_rents to authenticated;          -- writes go through set_standard_rents
grant select, insert, delete on public.room_amenities to authenticated;

alter table public.standard_rents enable row level security;
alter table public.standard_rents force row level security;
alter table public.room_amenities enable row level security;
alter table public.room_amenities force row level security;

create policy standard_rents_select on public.standard_rents for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));
create policy room_amenities_select on public.room_amenities for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));
create policy room_amenities_insert on public.room_amenities for insert to authenticated
  with check (public.auth_is_owner(org_id));
create policy room_amenities_delete on public.room_amenities for delete to authenticated
  using (public.auth_is_owner(org_id));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- "Old Mill Road, Wakad, Pune" → area "Old Mill Road, Wakad", city "Pune". No comma → city only.
create or replace function public.split_place(p_place text, out area text, out city text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_place, ''));
  v_cut integer;
begin
  if strpos(v, ',') > 0 then
    v_cut := length(v) - strpos(reverse(v), ',') + 1;
    area := nullif(btrim(left(v, v_cut - 1)), '');
    city := btrim(substr(v, v_cut + 1));
  else
    city := v;
  end if;
  if length(coalesce(city, '')) not between 1 and 80 or length(coalesce(area, 'x')) > 120 then
    raise exception 'Enter the area and city, like "Wakad, Pune"' using errcode = '22023';
  end if;
end;
$$;

-- The owner of the PG's account, or an error. Returns the org.
create or replace function public.require_pg_owner(p_property_id uuid)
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
  perform public.require_owner(v_org);
  return v_org;
end;
$$;

-- ---------------------------------------------------------------------------
-- Step 1: create the PG, or update its details.
-- ---------------------------------------------------------------------------
create or replace function public.save_pg_details(
  p_org_id uuid, p_property_id uuid, p_name text, p_place text, p_type public.pg_type, p_upi text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  v_upi   text := nullif(btrim(coalesce(p_upi, '')), '');
  v_place record;
  v_id    uuid := p_property_id;
begin
  perform public.require_owner(p_org_id);
  if length(v_name) not between 1 and 120 then
    raise exception 'Enter your PG''s name' using errcode = '22023';
  end if;
  if btrim(coalesce(p_place, '')) = '' then
    raise exception 'Enter the area and city' using errcode = '22023';
  end if;
  if p_type is null then
    raise exception 'Pick the kind of PG' using errcode = '22023';
  end if;
  if v_upi is null then
    raise exception 'Enter the UPI ID rent should go to' using errcode = '22023';
  end if;
  v_place := public.split_place(p_place);

  if v_id is null then
    insert into public.properties (org_id, name, city, area, pg_type, setup_step)
    values (p_org_id, v_name, v_place.city, v_place.area, p_type, 2)
    returning id into v_id;
    insert into public.property_settings (property_id, org_id, upi_id) values (v_id, p_org_id, v_upi);
    perform public.write_audit(p_org_id, 'property.created', 'properties', v_id);
  else
    update public.properties
    set name = v_name, city = v_place.city, area = v_place.area, pg_type = p_type,
        setup_step = greatest(setup_step, 2)
    where id = v_id and org_id = p_org_id;
    if not found then
      raise exception 'PG not found' using errcode = 'P0002';
    end if;
    update public.property_settings set upi_id = v_upi where property_id = v_id;
  end if;
  return v_id;
end;
$$;

-- Step 2 saves property_settings directly (owner-only RLS); this moves setup on.
create or replace function public.set_setup_step(p_property_id uuid, p_step smallint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_pg_owner(p_property_id);
  update public.properties set setup_step = greatest(setup_step, least(greatest(p_step, 1), 5))
  where id = p_property_id and live_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Step 3: floors, rooms and beds. Replaces the whole layout; only before go-live.
-- p_floors: [{"rooms": 3, "beds": 3}, ...], ground floor first.
-- ---------------------------------------------------------------------------
create or replace function public.setup_layout(p_property_id uuid, p_floors jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := public.require_pg_owner(p_property_id);
  v_floor  uuid;
  v_room   uuid;
  v_key    text;
  v_rooms  integer;
  v_beds   integer;
  v_i      integer := 0;
  v_total_rooms integer := 0;
  v_total_beds  integer := 0;
  v_item   jsonb;
begin
  if exists (select 1 from public.properties where id = p_property_id and live_at is not null) then
    raise exception 'This PG is already live. Change rooms on the Rooms tab.' using errcode = '55000';
  end if;
  if jsonb_typeof(p_floors) is distinct from 'array'
     or jsonb_array_length(p_floors) not between 1 and 10 then
    raise exception 'Add 1 to 10 floors' using errcode = '22023';
  end if;

  delete from public.beds where property_id = p_property_id;
  delete from public.rooms where property_id = p_property_id;
  delete from public.floors where property_id = p_property_id;

  for v_item in select * from jsonb_array_elements(p_floors) loop
    v_rooms := (v_item ->> 'rooms')::integer;
    v_beds  := (v_item ->> 'beds')::integer;
    if v_rooms is null or v_rooms not between 1 and 30 then
      raise exception 'Each floor has 1 to 30 rooms' using errcode = '22023';
    end if;
    if v_beds is null or v_beds not between 1 and 6 then
      raise exception 'Each room has 1 to 6 beds' using errcode = '22023';
    end if;
    v_key := case when v_i = 0 then 'G' else v_i::text end;
    insert into public.floors (org_id, property_id, name, sort)
    values (v_org, p_property_id, case when v_i = 0 then 'Ground' else 'Floor ' || v_i end, v_i)
    returning id into v_floor;
    for r in 1 .. v_rooms loop
      insert into public.rooms (org_id, property_id, floor_id, name, sort)
      values (v_org, p_property_id, v_floor, v_key || lpad(r::text, 2, '0'), r - 1)
      returning id into v_room;
      insert into public.beds (org_id, property_id, room_id, label)
      select v_org, p_property_id, v_room, chr(64 + b) from generate_series(1, v_beds) as b;
    end loop;
    v_total_rooms := v_total_rooms + v_rooms;
    v_total_beds := v_total_beds + v_rooms * v_beds;
    v_i := v_i + 1;
  end loop;

  -- Rents for room sizes no longer used go.
  delete from public.standard_rents s
  where s.property_id = p_property_id
    and s.beds_per_room not in (
      select (f ->> 'beds')::smallint from jsonb_array_elements(p_floors) f);

  perform public.write_audit(v_org, 'property.layout_set', 'properties', p_property_id,
    jsonb_build_object('rooms', v_total_rooms, 'beds', v_total_beds));
  return jsonb_build_object('rooms', v_total_rooms, 'beds', v_total_beds);
end;
$$;

-- Standard rent per bed. p_rents: [{"beds": 2, "rent": 1000000}, ...] (paise, whole rupees).
create or replace function public.set_standard_rents(p_property_id uuid, p_rents jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := public.require_pg_owner(p_property_id);
  v_item jsonb;
  v_beds integer;
  v_rent bigint;
begin
  if jsonb_typeof(p_rents) is distinct from 'array' then
    raise exception 'Enter the rent per bed' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(p_rents) loop
    v_beds := (v_item ->> 'beds')::integer;
    v_rent := (v_item ->> 'rent')::bigint;
    if v_beds is null or v_beds not between 1 and 12 then
      raise exception 'Room size must be 1 to 12 beds' using errcode = '22023';
    end if;
    if v_rent is null or v_rent <= 0 or v_rent % 100 <> 0 or v_rent > 100000000 then
      raise exception 'Enter the rent per bed in whole rupees' using errcode = '22023';
    end if;
    insert into public.standard_rents (org_id, property_id, beds_per_room, rent)
    values (v_org, p_property_id, v_beds, v_rent)
    on conflict (property_id, beds_per_room) do update set rent = excluded.rent, updated_at = now();
  end loop;
  perform public.write_audit(v_org, 'property.standard_rents_set', 'properties', p_property_id,
    jsonb_build_object('sizes', jsonb_array_length(p_rents)));
end;
$$;

-- Step 4: "I manage the PG myself".
create or replace function public.set_self_managed(p_property_id uuid, p_self boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_pg_owner(p_property_id);
  update public.properties set self_managed = coalesce(p_self, false) where id = p_property_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Step 5: go live. Idempotent.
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
  perform public.write_audit(v_org, 'property.live', 'properties', p_property_id);
end;
$$;

-- New owner accounts start their PG in setup (step 1 is half filled: name and area).
-- create_owner_account inserts with the defaults: setup_step 1, live_at null.

revoke execute on function public.split_place(text) from public, anon;
grant execute on function public.split_place(text) to authenticated;
revoke execute on function public.require_pg_owner(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'public.save_pg_details(uuid, uuid, text, text, public.pg_type, text)',
    'public.set_setup_step(uuid, smallint)',
    'public.setup_layout(uuid, jsonb)',
    'public.set_standard_rents(uuid, jsonb)',
    'public.set_self_managed(uuid, boolean)',
    'public.go_live(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
