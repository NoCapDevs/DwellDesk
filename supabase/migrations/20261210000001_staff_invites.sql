-- Staff invites and roles (roadmap 1.2). Spec: docs/specs/2026-12-10-staff-invites/spec.md

create type public.invite_status as enum ('pending', 'accepted', 'revoked');

create table public.staff_invites (
  id            uuid primary key default public.uuid_v7(),
  org_id        uuid not null references public.organizations (id),
  phone         text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  role          public.membership_role not null default 'warden' check (role = 'warden'),
  property_ids  uuid[] not null default '{}',
  status        public.invite_status not null default 'pending',
  invited_by    uuid not null references auth.users (id),
  expires_at    timestamptz not null default now() + interval '14 days',
  accepted_at   timestamptz,
  accepted_by   uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index staff_invites_one_pending on public.staff_invites (org_id, phone)
  where status = 'pending';
create index staff_invites_phone_idx on public.staff_invites (phone) where status = 'pending';

create trigger staff_invites_touch before update on public.staff_invites
  for each row execute function public.touch_updated_at();

revoke all on public.staff_invites from anon, authenticated;
grant select on public.staff_invites to authenticated;
alter table public.staff_invites enable row level security;
alter table public.staff_invites force row level security;
create policy staff_invites_select on public.staff_invites for select to authenticated
  using (public.auth_is_owner(org_id));

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
create or replace function public.require_owner(p_org_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.auth_is_owner(p_org_id) then
    raise exception 'Only the owner can do this' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.assert_properties_in_org(p_org_id uuid, p_property_ids uuid[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from unnest(coalesce(p_property_ids, '{}')) as x(id)
    where not exists (select 1 from public.properties p where p.id = x.id and p.org_id = p_org_id)
  ) then
    raise exception 'Building not found' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Owner actions
-- ---------------------------------------------------------------------------
create or replace function public.invite_staff(p_org_id uuid, p_phone text, p_property_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.require_owner(p_org_id);
  if p_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_property_ids), 0) = 0 then
    raise exception 'Pick at least one building' using errcode = '22023';
  end if;
  perform public.assert_properties_in_org(p_org_id, p_property_ids);
  if exists (
    select 1 from public.memberships m join auth.users u on u.id = m.user_id
    where m.org_id = p_org_id and m.status = 'active' and '+' || ltrim(u.phone, '+') = p_phone
  ) then
    raise exception 'This number is already on your staff' using errcode = '23505';
  end if;

  -- Re-inviting replaces an older pending invite for the same number.
  update public.staff_invites set status = 'revoked'
  where org_id = p_org_id and phone = p_phone and status = 'pending';

  insert into public.staff_invites (org_id, phone, property_ids, invited_by)
  values (p_org_id, p_phone, p_property_ids, auth.uid())
  returning id into v_id;

  perform public.write_audit(p_org_id, 'staff.invited', 'staff_invites', v_id,
    jsonb_build_object('property_count', cardinality(p_property_ids)));
  return v_id;
end;
$$;

create or replace function public.revoke_staff_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select org_id into v_org from public.staff_invites where id = p_invite_id and status = 'pending';
  if v_org is null then
    raise exception 'Invite not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_org);
  update public.staff_invites set status = 'revoked' where id = p_invite_id;
  perform public.write_audit(v_org, 'staff.invite_revoked', 'staff_invites', p_invite_id);
end;
$$;

create or replace function public.set_staff_properties(p_membership_id uuid, p_property_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m public.memberships;
begin
  select * into v_m from public.memberships where id = p_membership_id and status = 'active';
  if v_m.id is null then
    raise exception 'Staff member not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_m.org_id);
  if v_m.role <> 'warden' then
    raise exception 'Owners see every building' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_property_ids), 0) = 0 then
    raise exception 'Pick at least one building' using errcode = '22023';
  end if;
  perform public.assert_properties_in_org(v_m.org_id, p_property_ids);

  delete from public.membership_properties
  where membership_id = v_m.id and property_id <> all (p_property_ids);
  insert into public.membership_properties (org_id, membership_id, property_id)
  select v_m.org_id, v_m.id, x from unnest(p_property_ids) as x
  on conflict do nothing;

  perform public.write_audit(v_m.org_id, 'staff.properties_changed', 'memberships', v_m.id,
    jsonb_build_object('property_count', cardinality(p_property_ids)));
end;
$$;

create or replace function public.remove_staff(p_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m public.memberships;
begin
  select * into v_m from public.memberships where id = p_membership_id and status = 'active';
  if v_m.id is null then
    raise exception 'Staff member not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_m.org_id);
  if v_m.user_id = auth.uid() then
    raise exception 'You can''t remove yourself' using errcode = '22023';
  end if;
  if v_m.role = 'owner' then
    raise exception 'Owners can''t be removed here' using errcode = '22023';
  end if;
  delete from public.membership_properties where membership_id = v_m.id;
  update public.memberships set status = 'revoked' where id = v_m.id;
  perform public.write_audit(v_m.org_id, 'staff.removed', 'memberships', v_m.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Called after every sign-in. Idempotent.
-- ---------------------------------------------------------------------------
create or replace function public.accept_staff_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_phone text;
  v_inv   public.staff_invites;
  v_mid   uuid;
  v_count integer := 0;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select '+' || ltrim(phone, '+') into v_phone from auth.users where id = v_user;
  if v_phone is null then
    return 0;
  end if;

  for v_inv in
    select * from public.staff_invites
    where phone = v_phone and status = 'pending' and expires_at > now()
    for update
  loop
    insert into public.memberships (org_id, user_id, role)
    values (v_inv.org_id, v_user, v_inv.role)
    on conflict (org_id, user_id) do update set status = 'active', role = excluded.role
    returning id into v_mid;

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

-- Owners list their staff with names/phones (profiles RLS hides co-members from wardens).
create or replace view public.staff_list with (security_invoker = true) as
select
  m.id as membership_id,
  m.org_id,
  m.user_id,
  m.role,
  p.full_name,
  p.phone,
  coalesce(
    (select array_agg(mp.property_id order by mp.property_id)
     from public.membership_properties mp where mp.membership_id = m.id),
    '{}'
  ) as property_ids,
  m.created_at
from public.memberships m
left join public.profiles p on p.id = m.user_id
where m.status = 'active';

revoke all on public.staff_list from anon, authenticated;
grant select on public.staff_list to authenticated;

revoke execute on function public.require_owner(uuid) from public, anon, authenticated;
revoke execute on function public.assert_properties_in_org(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.invite_staff(uuid, text, uuid[]) from public, anon;
revoke execute on function public.revoke_staff_invite(uuid) from public, anon;
revoke execute on function public.set_staff_properties(uuid, uuid[]) from public, anon;
revoke execute on function public.remove_staff(uuid) from public, anon;
revoke execute on function public.accept_staff_invites() from public, anon;
grant execute on function public.invite_staff(uuid, text, uuid[]) to authenticated;
grant execute on function public.revoke_staff_invite(uuid) to authenticated;
grant execute on function public.set_staff_properties(uuid, uuid[]) to authenticated;
grant execute on function public.remove_staff(uuid) to authenticated;
grant execute on function public.accept_staff_invites() to authenticated;
