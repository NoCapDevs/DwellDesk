-- Email sign-in codes for staff. Spec: docs/specs/2026-12-12-email-sign-in/spec.md

-- Lower-case, one @, a dot in the domain, no spaces. Real checking is the code we email.
create or replace function public.is_valid_email(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_email is not null
     and length(p_email) <= 254
     and p_email = lower(p_email)
     and p_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$';
$$;

-- ---------------------------------------------------------------------------
-- profiles.email: owners see their wardens' emails (same RLS as phone).
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column email text check (email is null or public.is_valid_email(email));

update public.profiles p
set email = lower(u.email)
from auth.users u
where u.id = p.id and u.email is not null and public.is_valid_email(lower(u.email));

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, phone, email)
  values (
    new.id,
    case when new.phone ~ '^\+?91[6-9][0-9]{9}$' then '+' || ltrim(new.phone, '+') else null end,
    case when public.is_valid_email(lower(new.email)) then lower(new.email) else null end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- staff_invites: by phone or by email, never both.
-- ---------------------------------------------------------------------------
alter table public.staff_invites alter column phone drop not null;
alter table public.staff_invites
  add column email text check (email is null or public.is_valid_email(email)),
  add constraint staff_invites_one_contact check (num_nonnulls(phone, email) = 1);

create unique index staff_invites_one_pending_email on public.staff_invites (org_id, email)
  where status = 'pending' and email is not null;
create index staff_invites_email_idx on public.staff_invites (email)
  where status = 'pending' and email is not null;

create or replace function public.invite_staff_email(p_org_id uuid, p_email text, p_property_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  perform public.require_owner(p_org_id);
  if not public.is_valid_email(v_email) then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_property_ids), 0) = 0 then
    raise exception 'Pick at least one building' using errcode = '22023';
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

  insert into public.staff_invites (org_id, phone, email, property_ids, invited_by)
  values (p_org_id, null, v_email, p_property_ids, auth.uid())
  returning id into v_id;

  perform public.write_audit(p_org_id, 'staff.invited', 'staff_invites', v_id,
    jsonb_build_object('property_count', cardinality(p_property_ids), 'by', 'email'));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Called after every sign-in. Matches the phone, or the email once Auth has confirmed it
-- (an email code sign-in confirms it). Idempotent.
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

-- staff_list gains email (new column at the end, so `create or replace` is allowed).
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
  m.created_at,
  p.email
from public.memberships m
left join public.profiles p on p.id = m.user_id
where m.status = 'active';

revoke all on public.staff_list from anon, authenticated;
grant select on public.staff_list to authenticated;

revoke execute on function public.invite_staff_email(uuid, text, uuid[]) from public, anon;
grant execute on function public.invite_staff_email(uuid, text, uuid[]) to authenticated;
revoke execute on function public.accept_staff_invites() from public, anon;
grant execute on function public.accept_staff_invites() to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
