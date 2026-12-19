-- Accounts: sign in, create an owner account, wardens by name. Roadmap 1.1, 1.2.
-- Spec: docs/specs/2026-12-19-accounts/spec.md

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.properties
  add column area text check (area is null or length(btrim(area)) between 1 and 120);

alter table public.staff_invites
  add column full_name text check (full_name is null or length(btrim(full_name)) between 1 and 120);

alter table public.memberships
  add column added_by uuid references auth.users (id),
  add column welcomed_at timestamptz;

-- Everyone already using DwellDesk has been welcomed.
update public.memberships set welcomed_at = created_at where welcomed_at is null;

-- ---------------------------------------------------------------------------
-- An owner creates their account and first PG in one step.
-- ---------------------------------------------------------------------------
create or replace function public.create_owner_account(
  p_full_name text, p_pg_name text, p_area_city text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_name  text := btrim(coalesce(p_full_name, ''));
  v_pg    text := btrim(coalesce(p_pg_name, ''));
  v_place text := btrim(coalesce(p_area_city, ''));
  v_cut   integer;
  v_area  text;
  v_city  text;
  v_org   uuid;
  v_prop  uuid;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships where user_id = v_user and status = 'active') then
    raise exception 'This email already has an account' using errcode = '23505';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'Enter your name' using errcode = '22023';
  end if;
  if length(v_pg) not between 1 and 120 then
    raise exception 'Enter your PG''s name' using errcode = '22023';
  end if;
  if length(v_place) not between 1 and 200 then
    raise exception 'Enter the area and city' using errcode = '22023';
  end if;

  -- "Wakad, Pune": the city is after the last comma, the area before it.
  v_cut := length(v_place) - strpos(reverse(v_place), ',') + 1;
  if strpos(v_place, ',') > 0 then
    v_area := nullif(btrim(left(v_place, v_cut - 1)), '');
    v_city := btrim(substr(v_place, v_cut + 1));
  else
    v_city := v_place;
  end if;
  if length(coalesce(v_city, '')) not between 1 and 80 or length(coalesce(v_area, 'x')) > 120 then
    raise exception 'Enter the area and city, like "Wakad, Pune"' using errcode = '22023';
  end if;

  insert into public.organizations (name, created_by) values (v_pg, v_user) returning id into v_org;
  insert into public.memberships (org_id, user_id, role, welcomed_at)
  values (v_org, v_user, 'owner', now());
  insert into public.properties (org_id, name, city, area)
  values (v_org, v_pg, v_city, v_area) returning id into v_prop;
  insert into public.property_settings (property_id, org_id) values (v_prop, v_org);
  update public.profiles set full_name = v_name where id = v_user;

  perform public.write_audit(v_org, 'org.created', 'organizations', v_org);
  perform public.write_audit(v_org, 'property.created', 'properties', v_prop);
  return v_prop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Wardens are added by name + email + PG.
-- ---------------------------------------------------------------------------
drop function public.invite_staff_email(uuid, text, uuid[]);

create or replace function public.invite_staff_email(
  p_org_id uuid, p_email text, p_property_ids uuid[], p_full_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name  text := nullif(btrim(coalesce(p_full_name, '')), '');
  v_id uuid;
begin
  perform public.require_owner(p_org_id);
  if not public.is_valid_email(v_email) then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if v_name is not null and length(v_name) > 120 then
    raise exception 'Keep the name under 120 letters' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_property_ids), 0) = 0 then
    raise exception 'Pick at least one PG' using errcode = '22023';
  end if;
  perform public.assert_properties_in_org(p_org_id, p_property_ids);
  if exists (
    select 1 from public.memberships m join auth.users u on u.id = m.user_id
    where m.org_id = p_org_id and m.status = 'active' and lower(u.email) = v_email
  ) then
    raise exception 'This email is already on your staff' using errcode = '23505';
  end if;

  -- Re-inviting replaces an older pending invite for the same email.
  update public.staff_invites set status = 'revoked'
  where org_id = p_org_id and email = v_email and status = 'pending';

  insert into public.staff_invites (org_id, phone, email, property_ids, invited_by, full_name)
  values (p_org_id, null, v_email, p_property_ids, auth.uid(), v_name)
  returning id into v_id;

  perform public.write_audit(p_org_id, 'staff.invited', 'staff_invites', v_id,
    jsonb_build_object('property_count', cardinality(p_property_ids), 'by', 'email'));
  return v_id;
end;
$$;

-- Accepting an invite records who added the warden and asks for a welcome.
create or replace function public.accept_staff_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_phone text;
  v_email text;
  v_inv   public.staff_invites;
  v_mid   uuid;
  v_count integer := 0;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select
    case when phone is not null and phone <> '' then '+' || ltrim(phone, '+') end,
    case when email_confirmed_at is not null then lower(email) end
  into v_phone, v_email
  from auth.users where id = v_user;
  if v_phone is null and v_email is null then
    return 0;
  end if;

  for v_inv in
    select * from public.staff_invites
    where status = 'pending' and expires_at > now()
      and ((v_phone is not null and phone = v_phone) or (v_email is not null and email = v_email))
    for update
  loop
    insert into public.memberships (org_id, user_id, role, added_by, welcomed_at)
    values (v_inv.org_id, v_user, v_inv.role, v_inv.invited_by, null)
    on conflict (org_id, user_id) do update
      set status = 'active', role = excluded.role, added_by = excluded.added_by, welcomed_at = null
    returning id into v_mid;

    if v_inv.full_name is not null then
      update public.profiles set full_name = v_inv.full_name
      where id = v_user and full_name is null;
    end if;

    insert into public.membership_properties (org_id, membership_id, property_id)
    select v_inv.org_id, v_mid, p.id
    from public.properties p
    where p.org_id = v_inv.org_id and p.id = any (v_inv.property_ids)
    on conflict do nothing;

    update public.staff_invites
    set status = 'accepted', accepted_at = now(), accepted_by = v_user
    where id = v_inv.id;

    perform public.write_audit(v_inv.org_id, 'staff.joined', 'memberships', v_mid);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- First sign-in welcome for a warden.
-- ---------------------------------------------------------------------------
create or replace function public.staff_welcome()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'membership_id', m.id,
    'role', m.role,
    'first_name', split_part(coalesce(me.full_name, ''), ' ', 1),
    'added_by', split_part(coalesce(adder.full_name, ''), ' ', 1),
    'places', coalesce((
      select jsonb_agg(jsonb_build_object('name', p.name, 'area', p.area, 'city', p.city)
                       order by p.created_at, p.id)
      from public.membership_properties mp
      join public.properties p on p.id = mp.property_id
      where mp.membership_id = m.id), '[]'::jsonb)
  )
  from public.memberships m
  left join public.profiles me on me.id = m.user_id
  left join public.profiles adder on adder.id = m.added_by
  where m.user_id = auth.uid() and m.status = 'active' and m.welcomed_at is null
  order by m.created_at
  limit 1;
$$;

create or replace function public.mark_welcomed(p_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.memberships set welcomed_at = now()
  where id = p_membership_id and user_id = auth.uid() and welcomed_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function public.create_owner_account(text, text, text) from public, anon;
grant execute on function public.create_owner_account(text, text, text) to authenticated;
revoke execute on function public.invite_staff_email(uuid, text, uuid[], text) from public, anon;
grant execute on function public.invite_staff_email(uuid, text, uuid[], text) to authenticated;
revoke execute on function public.accept_staff_invites() from public, anon;
grant execute on function public.accept_staff_invites() to authenticated;
revoke execute on function public.staff_welcome() from public, anon;
grant execute on function public.staff_welcome() to authenticated;
revoke execute on function public.mark_welcomed(uuid) from public, anon;
grant execute on function public.mark_welcomed(uuid) to authenticated;
