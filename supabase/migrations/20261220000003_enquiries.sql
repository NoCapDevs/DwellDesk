-- Desk QR enquiries (roadmap 1.9). Spec: docs/specs/2026-12-20-desk-qr-enquiries/spec.md

alter table public.properties add column enquiry_token text unique;

create type public.enquiry_status as enum ('new', 'visit_fixed', 'visited', 'link_sent', 'moved_in', 'closed');
create type public.visit_time as enum ('morning', 'afternoon', 'evening');

create table public.enquiries (
  id               uuid primary key default public.uuid_v7(),
  org_id           uuid not null,
  property_id      uuid not null,
  full_name        text not null check (length(btrim(full_name)) between 1 and 120),
  phone            text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  beds_per_room    smallint check (beds_per_room is null or beds_per_room between 1 and 12),
  move_in_month    date not null check (extract(day from move_in_month) = 1),
  visit_time       public.visit_time not null,
  whatsapp_opt_in  boolean not null default false,
  opt_in_at        timestamptz,
  opt_in_wording   text check (opt_in_wording is null or length(opt_in_wording) <= 300),
  status           public.enquiry_status not null default 'new',
  visit_on         date,
  invite_id        uuid references public.invites (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  check (whatsapp_opt_in = (opt_in_at is not null) and whatsapp_opt_in = (opt_in_wording is not null)),
  check (status <> 'visit_fixed' or visit_on is not null),
  check (status not in ('link_sent', 'moved_in') or invite_id is not null)
);
create index enquiries_property_idx on public.enquiries (org_id, property_id, created_at desc);
create index enquiries_phone_idx on public.enquiries (property_id, phone);

revoke all on public.enquiries from anon, authenticated;
grant select on public.enquiries to authenticated;   -- writes go through the functions below
alter table public.enquiries enable row level security;
alter table public.enquiries force row level security;
create policy enquiries_select on public.enquiries for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));

-- ---------------------------------------------------------------------------
-- Staff: the PG's public enquiry token (made when first asked for).
-- ---------------------------------------------------------------------------
create or replace function public.enquiry_token(p_property_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.properties;
begin
  select * into v from public.properties where id = p_property_id;
  if v.id is null or v.id not in (select public.auth_property_ids(v.org_id)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  if v.enquiry_token is null then
    update public.properties
    set enquiry_token = rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=')
    where id = v.id
    returning * into v;
  end if;
  return v.enquiry_token;
end;
$$;

create or replace function public.enquiry_opt_in_wording(p_pg_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'Send me WhatsApp messages when a bed opens at ' || p_pg_name || '. I can stop them any time.';
$$;

-- ---------------------------------------------------------------------------
-- Public: what the desk QR shows. Null for an unknown token or a PG that is not live.
-- ---------------------------------------------------------------------------
create or replace function public.enquiry_view(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.properties;
  v_today date := public.today_ist();
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{22}$' then
    return null;
  end if;
  select * into v from public.properties where enquiry_token = p_token and live_at is not null;
  if v.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'pg_name', v.name,
    'area', v.area,
    'city', v.city,
    'pg_type', v.pg_type,
    'notice_days', coalesce(s.notice_days, 30),
    'lock_in_months', coalesce(s.lock_in_months, 0),
    'deposit_months', coalesce(s.deposit_months, 2),
    'house_rules', s.house_rules,
    'opt_in_wording', public.enquiry_opt_in_wording(v.name),
    'types', coalesce((
      select jsonb_agg(jsonb_build_object(
               'beds', t.beds, 'rent', sr.rent, 'free_now', t.free_now, 'opens_on', t.opens_on,
               'amenities', t.amenities) order by t.beds)
      from (
        select r.beds,
               count(*) filter (where b.free_now)::int as free_now,
               min(b.opens_on) filter (where not b.free_now) as opens_on,
               coalesce((select array_agg(distinct ra.amenity order by ra.amenity)
                         from public.room_amenities ra
                         where ra.property_id = v.id
                           and ra.room_id in (select x.id from public.rooms x
                                              where x.property_id = v.id
                                                and (select count(*) from public.beds y where y.room_id = x.id) = r.beds)),
                        '{}') as amenities
        from (
          select x.id as room_id, (select count(*) from public.beds y where y.room_id = x.id)::int as beds
          from public.rooms x where x.property_id = v.id
        ) r
        join lateral (
          select bd.id,
                 not exists (select 1 from public.bed_assignments a
                             where a.bed_id = bd.id and a.status <> 'cancelled'
                               and a.period && daterange(v_today, null, '[)'))
                 and not exists (select 1 from public.invites i
                                 where i.bed_id = bd.id and i.used_at is null and i.revoked_at is null
                                   and i.expires_at > now()) as free_now,
                 (select max(upper(a.period)) from public.bed_assignments a
                  where a.bed_id = bd.id and a.status <> 'cancelled'
                    and a.period && daterange(v_today, null, '[)')
                  having bool_and(not upper_inf(a.period))) as opens_on
          from public.beds bd where bd.room_id = r.room_id and not bd.blocked
        ) b on true
        where r.beds > 0
        group by r.beds
      ) t
      left join public.standard_rents sr on sr.property_id = v.id and sr.beds_per_room = t.beds
    ), '[]'::jsonb)
  )
  from (select 1) one left join public.property_settings s on s.property_id = v.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public: I'm interested. Same mobile within 30 days (still open) updates that enquiry.
-- ---------------------------------------------------------------------------
create or replace function public.submit_enquiry(
  p_token text, p_full_name text, p_phone text, p_beds_per_room smallint, p_move_in_month date,
  p_visit_time public.visit_time, p_opt_in boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.properties;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_this_month date := date_trunc('month', public.today_ist())::date;
  v_id uuid;
  v_wording text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'This page is not available' using errcode = 'P0002';
  end if;
  select * into v from public.properties where enquiry_token = p_token and live_at is not null;
  if v.id is null then
    raise exception 'This page is not available' using errcode = 'P0002';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'Enter your name' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  end if;
  if p_beds_per_room is not null and p_beds_per_room not between 1 and 12 then
    raise exception 'Pick a room type' using errcode = '22023';
  end if;
  if p_move_in_month is null or extract(day from p_move_in_month) <> 1
     or p_move_in_month < v_this_month or p_move_in_month > (v_this_month + interval '5 months')::date then
    raise exception 'Pick the month you want to move in' using errcode = '22023';
  end if;
  if p_visit_time is null then
    raise exception 'Pick a time to visit' using errcode = '22023';
  end if;
  v_wording := case when coalesce(p_opt_in, false) then public.enquiry_opt_in_wording(v.name) end;

  select id into v_id from public.enquiries
  where property_id = v.id and phone = p_phone and status not in ('moved_in', 'closed')
    and created_at > now() - interval '30 days'
  order by created_at desc limit 1;

  if v_id is not null then
    update public.enquiries set
      full_name = v_name, beds_per_room = p_beds_per_room, move_in_month = p_move_in_month,
      visit_time = p_visit_time,
      whatsapp_opt_in = coalesce(p_opt_in, false),
      opt_in_at = case when coalesce(p_opt_in, false) then coalesce(opt_in_at, now()) end,
      opt_in_wording = v_wording,
      updated_at = now()
    where id = v_id;
    return;
  end if;

  if (select count(*) from public.enquiries
      where property_id = v.id and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Too many enquiries right now. Please try again in an hour, or call the PG.' using errcode = '55000';
  end if;
  insert into public.enquiries (org_id, property_id, full_name, phone, beds_per_room, move_in_month,
                                visit_time, whatsapp_opt_in, opt_in_at, opt_in_wording)
  values (v.org_id, v.id, v_name, p_phone, p_beds_per_room, p_move_in_month, p_visit_time,
          coalesce(p_opt_in, false), case when coalesce(p_opt_in, false) then now() end, v_wording);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff: move an enquiry along. Link sent / moved in come from the joining link.
-- ---------------------------------------------------------------------------
create or replace function public.set_enquiry_status(p_id uuid, p_status public.enquiry_status, p_visit_on date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.enquiries;
begin
  select * into v from public.enquiries where id = p_id;
  if v.id is null or v.property_id not in (select public.auth_property_ids(v.org_id)) then
    raise exception 'Enquiry not found' using errcode = 'P0002';
  end if;
  if p_status not in ('new', 'visit_fixed', 'visited', 'closed') then
    raise exception 'Send a joining link to move this enquiry on' using errcode = '22023';
  end if;
  if v.status = 'moved_in' then
    raise exception 'This person has moved in' using errcode = '55000';
  end if;
  if p_status = 'visit_fixed' and (p_visit_on is null or p_visit_on < public.today_ist()
                                   or p_visit_on > public.today_ist() + 60) then
    raise exception 'Pick a visit date in the next 60 days' using errcode = '22023';
  end if;
  update public.enquiries set
    status = p_status,
    visit_on = case when p_status = 'visit_fixed' then p_visit_on else visit_on end,
    updated_at = now()
  where id = v.id;
end;
$$;

-- Staff: the joining link made from this enquiry (by its token, as createBedLink returns it).
create or replace function public.attach_enquiry_link(p_id uuid, p_link_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.enquiries;
  v_invite public.invites;
begin
  select * into v from public.enquiries where id = p_id;
  if v.id is null or v.property_id not in (select public.auth_property_ids(v.org_id)) then
    raise exception 'Enquiry not found' using errcode = 'P0002';
  end if;
  select * into v_invite from public.invites
  where token_hash = extensions.digest(coalesce(p_link_token, ''), 'sha256');
  if v_invite.id is null or v_invite.property_id <> v.property_id then
    raise exception 'Joining link not found' using errcode = 'P0002';
  end if;
  update public.enquiries set status = 'link_sent', invite_id = v_invite.id, updated_at = now()
  where id = v.id and status <> 'moved_in';
end;
$$;

-- A used joining link moves its enquiry to Moved in.
create or replace function public.enquiry_moved_in()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.enquiries set status = 'moved_in', updated_at = now()
  where invite_id = new.id and status <> 'moved_in';
  return new;
end;
$$;
create trigger invites_enquiry_moved_in
  after update of used_at on public.invites
  for each row when (old.used_at is null and new.used_at is not null)
  execute function public.enquiry_moved_in();

revoke execute on function public.enquiry_token(uuid) from public, anon;
revoke execute on function public.enquiry_opt_in_wording(text) from public, anon, authenticated;
revoke execute on function public.set_enquiry_status(uuid, public.enquiry_status, date) from public, anon;
revoke execute on function public.attach_enquiry_link(uuid, text) from public, anon;
revoke execute on function public.enquiry_moved_in() from public, anon, authenticated;
revoke execute on function public.enquiry_view(text) from public;
revoke execute on function public.submit_enquiry(text, text, text, smallint, date, public.visit_time, boolean) from public;
grant execute on function public.enquiry_token(uuid) to authenticated;
grant execute on function public.set_enquiry_status(uuid, public.enquiry_status, date) to authenticated;
grant execute on function public.attach_enquiry_link(uuid, text) to authenticated;
grant execute on function public.enquiry_view(text) to anon, authenticated;
grant execute on function public.submit_enquiry(text, text, text, smallint, date, public.visit_time, boolean) to anon, authenticated;
