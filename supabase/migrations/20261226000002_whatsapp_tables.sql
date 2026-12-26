-- WhatsApp assistant, task 1: one phone per person, one owner and one chosen warden per PG.
-- Spec: docs/specs/2026-12-26-wa-task-1-tables/spec.md

-- ---------------------------------------------------------------------------
-- Which way in was used. Old rows are web.
-- ---------------------------------------------------------------------------
alter table public.audit_log
  add column channel text not null default 'web' check (channel in ('web', 'whatsapp'));

-- ---------------------------------------------------------------------------
-- Who may use WhatsApp for a PG. The key allows one owner and one warden.
-- ---------------------------------------------------------------------------
create table public.wa_pg_access (
  org_id       uuid not null,
  property_id  uuid not null,
  role         public.membership_role not null,
  user_id      uuid not null references auth.users (id),
  created_at   timestamptz not null default now(),
  primary key (property_id, role),
  unique (property_id, user_id),
  foreign key (org_id, property_id) references public.properties (org_id, id)
);
create index wa_pg_access_user_idx on public.wa_pg_access (user_id);

revoke all on public.wa_pg_access from anon, authenticated;
grant select on public.wa_pg_access to authenticated;
alter table public.wa_pg_access enable row level security;
alter table public.wa_pg_access force row level security;
create policy wa_pg_access_select on public.wa_pg_access for select to authenticated
  using (public.auth_is_owner(org_id));

-- Unused and just-used linking codes. Only hashes; closed to app users.
create table public.wa_link_codes (
  code_hash    text primary key,
  user_id      uuid not null references auth.users (id),
  org_id       uuid not null,
  property_id  uuid not null,            -- the PG whose page the code was made on
  expires_at   timestamptz not null,
  used_at      timestamptz,
  created_at   timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id)
);
create unique index wa_link_codes_person_idx on public.wa_link_codes (user_id) where used_at is null;

revoke all on public.wa_link_codes from anon, authenticated;
alter table public.wa_link_codes enable row level security;
alter table public.wa_link_codes force row level security;

-- ---------------------------------------------------------------------------
-- Carry existing links over, then reshape wa_identities to one row per person.
-- ---------------------------------------------------------------------------
insert into public.wa_pg_access (org_id, property_id, role, user_id)
select i.org_id, i.property_id, i.role, i.user_id
from public.wa_identities i
join public.memberships m on m.org_id = i.org_id and m.user_id = i.user_id and m.status = 'active' and m.role = i.role
where i.status = 'active'
  and (i.role = 'owner' or exists (
    select 1 from public.membership_properties mp where mp.membership_id = m.id and mp.property_id = i.property_id));

-- An owner's phone serves every PG they own.
insert into public.wa_pg_access (org_id, property_id, role, user_id)
select p.org_id, p.id, 'owner', m.user_id
from public.memberships m
join public.properties p on p.org_id = m.org_id
where m.role = 'owner' and m.status = 'active'
  and exists (select 1 from public.wa_identities i where i.user_id = m.user_id and i.status = 'active')
on conflict do nothing;

drop policy wa_pending_actions_select on public.wa_pending_actions;
drop policy wa_identities_select on public.wa_identities;
drop policy wa_messages_select on public.wa_messages;

do $$
begin
  if exists (select 1 from public.wa_pending_actions) then
    raise exception 'wa_pending_actions is not empty; nothing should have written to it yet';
  end if;
end $$;
drop table public.wa_pending_actions;

-- Keep each person's newest linked row (or newest row, if none is linked); move messages to it.
create temporary table wa_keep on commit drop as
select distinct on (user_id) user_id, id
from public.wa_identities
order by user_id, (status = 'active') desc, linked_at desc nulls last, created_at desc;
update public.wa_messages m set identity_id = k.id
from public.wa_identities i join wa_keep k on k.user_id = i.user_id
where m.identity_id = i.id and i.id <> k.id;
delete from public.wa_identities i where not exists (select 1 from wa_keep k where k.id = i.id);

alter table public.wa_identities
  add column active_property_id uuid references public.properties (id),
  add column consent_at timestamptz;
update public.wa_identities set
  active_property_id = case when status = 'active' then property_id end,
  consent_at = coalesce(linked_at, created_at),
  wa_id = case when status = 'active' then wa_id end,
  linked_at = case when status = 'active' then linked_at end;
drop index public.wa_identities_number_idx;
alter table public.wa_identities
  drop column org_id, drop column property_id, drop column role, drop column code_hash,
  drop column code_expires_at, drop column status, drop column unlinked_at,
  alter column consent_at set not null,
  add constraint wa_identities_user_key unique (user_id),
  add constraint wa_identities_number_key unique (wa_id),
  -- Unlinked: the row stays (messages point at it) without the number.
  add constraint wa_identities_linked_check check ((wa_id is null) = (linked_at is null));
drop type public.wa_link_status;

revoke all on public.wa_identities from anon, authenticated;
revoke all on public.wa_messages from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Messages: what was understood, and one event never sends twice.
-- ---------------------------------------------------------------------------
alter table public.wa_messages
  add column matched_as text check (matched_as ~ '^[a-z0-9_]{1,40}$'),
  add column dedupe_key text unique check (length(dedupe_key) <= 200),
  add constraint wa_messages_dedupe_check check (dedupe_key is null or direction = 'out');

-- ---------------------------------------------------------------------------
-- Waiting for a Confirm tap. Tied to the person and the PG. Money in details is paise.
-- ---------------------------------------------------------------------------
create table public.wa_pending_actions (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  user_id      uuid not null references auth.users (id),
  action       text not null check (action ~ '^[a-z_]{1,40}$'),
  details      jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  expires_at   timestamptz not null,
  done_at      timestamptz,
  created_at   timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id)
);
create index wa_pending_actions_user_idx on public.wa_pending_actions (user_id, created_at desc);
revoke all on public.wa_pending_actions from anon, authenticated;
alter table public.wa_pending_actions enable row level security;
alter table public.wa_pending_actions force row level security;

-- ---------------------------------------------------------------------------
-- Access rules, held by triggers so no code path can skip them
-- ---------------------------------------------------------------------------
create or replace function public.wa_access_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid;
begin
  -- The locks make a removal at the same moment wait, and then clean up after us.
  select m.id into v_member from public.memberships m
  where m.org_id = new.org_id and m.user_id = new.user_id and m.role = new.role and m.status = 'active'
  for share;
  if v_member is not null and new.role = 'warden' then
    perform 1 from public.membership_properties mp
    where mp.membership_id = v_member and mp.property_id = new.property_id
    for share;
    if not found then
      v_member := null;
    end if;
  end if;
  if v_member is null then
    raise exception 'That person isn''t the % of this PG', new.role using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger wa_pg_access_check before insert or update on public.wa_pg_access
  for each row execute function public.wa_access_check();

create or replace function public.wa_membership_ended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'memberships' then
    delete from public.wa_pg_access a
    where a.org_id = old.org_id and a.user_id = old.user_id
      and (new.status <> 'active' or a.role <> new.role);
  else
    delete from public.wa_pg_access a
    using public.memberships m
    where m.id = old.membership_id and a.user_id = m.user_id
      and a.property_id = old.property_id and a.role = 'warden';
  end if;
  return null;
end;
$$;
create trigger memberships_wa_access after update of status, role on public.memberships
  for each row when (new.status is distinct from old.status or new.role is distinct from old.role)
  execute function public.wa_membership_ended();
create trigger membership_properties_wa_access after delete on public.membership_properties
  for each row execute function public.wa_membership_ended();

-- Losing access also stops alerts still waiting to go out.
create or replace function public.wa_access_ended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.wa_messages m
  set send_status = 'failed', error = 'no_access', updated_at = now()
  from public.wa_identities i
  where i.user_id = old.user_id and m.identity_id = i.id and m.property_id = old.property_id
    and m.kind = 'alert' and m.send_status = 'queued';
  return null;
end;
$$;
create trigger wa_pg_access_ended after delete on public.wa_pg_access
  for each row execute function public.wa_access_ended();

-- ---------------------------------------------------------------------------
-- Helpers (not callable by the app)
-- ---------------------------------------------------------------------------

-- The PGs a person can use on WhatsApp now. Membership is checked again on every call.
create or replace function public.wa_seats(p_user_id uuid)
returns table (org_id uuid, property_id uuid, role public.membership_role, pg_name text, enabled boolean, is_current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.org_id, a.property_id, a.role, p.name, coalesce(s.whatsapp_assistant, false),
         coalesce(i.active_property_id = a.property_id, false)
  from public.wa_pg_access a
  join public.properties p on p.id = a.property_id
  join public.memberships m
    on m.org_id = a.org_id and m.user_id = a.user_id and m.status = 'active' and m.role = a.role
  left join public.property_settings s on s.property_id = a.property_id
  left join public.wa_identities i on i.user_id = a.user_id
  where a.user_id = p_user_id
    and (a.role = 'owner' or exists (
      select 1 from public.membership_properties mp
      where mp.membership_id = m.id and mp.property_id = a.property_id));
$$;

-- The owner's place at every PG they own.
create or replace function public.wa_take_owner_seats(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.wa_pg_access (org_id, property_id, role, user_id)
  select p.org_id, p.id, 'owner', m.user_id
  from public.memberships m
  join public.properties p on p.org_id = m.org_id
  where m.user_id = p_user_id and m.role = 'owner' and m.status = 'active'
  on conflict do nothing;
$$;

-- A PG added after the owner linked their phone.
create or replace function public.wa_new_property()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.wa_take_owner_seats(m.user_id)
  from public.memberships m
  join public.wa_identities i on i.user_id = m.user_id and i.wa_id is not null
  where m.org_id = new.org_id and m.role = 'owner' and m.status = 'active';
  return null;
end;
$$;
create trigger properties_wa_access after insert on public.properties
  for each row execute function public.wa_new_property();

-- Message text and alert details go after 90 days. The worker will run this daily.
create or replace function public.wa_purge_old_text()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.wa_messages
  set body = null, params = case when params is not null then '{}'::jsonb end
  where created_at < now() - interval '90 days'
    and (body is not null or params <> '{}'::jsonb);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.wa_access_check() from public, anon, authenticated;
revoke execute on function public.wa_membership_ended() from public, anon, authenticated;
revoke execute on function public.wa_access_ended() from public, anon, authenticated;
revoke execute on function public.wa_seats(uuid) from public, anon, authenticated;
revoke execute on function public.wa_take_owner_seats(uuid) from public, anon, authenticated;
revoke execute on function public.wa_new_property() from public, anon, authenticated;
revoke execute on function public.wa_purge_old_text() from public, anon, authenticated;
grant execute on function public.wa_purge_old_text() to service_role;

-- ---------------------------------------------------------------------------
-- Web app (signed-in person)
-- ---------------------------------------------------------------------------
create or replace function public.my_wa_links(p_property_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_prop public.properties;
  v_role public.membership_role;
begin
  select * into v_prop from public.properties where id = p_property_id;
  if v_prop.id is null or v_prop.id not in (select public.auth_property_ids(v_prop.org_id)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  select m.role into v_role from public.memberships m
  where m.org_id = v_prop.org_id and m.user_id = auth.uid() and m.status = 'active';

  return jsonb_build_object(
    'enabled', coalesce((select s.whatsapp_assistant from public.property_settings s where s.property_id = v_prop.id), false),
    'role', v_role,
    'allowed', v_role = 'owner' or exists (
      select 1 from public.wa_seats(auth.uid()) s where s.property_id = v_prop.id),
    'mine', (
      select jsonb_build_object('number_end', right(i.wa_id, 3), 'alerts_on', i.alerts_on)
      from public.wa_identities i where i.user_id = auth.uid() and i.wa_id is not null),
    'wardens', case when v_role = 'owner' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'name', coalesce(pr.full_name, 'Warden'),
        'chosen', a.user_id is not null,
        'number_end', case when a.user_id is not null then right(i.wa_id, 3) end
      ) order by pr.full_name, m.created_at)
      from public.memberships m
      join public.membership_properties mp on mp.membership_id = m.id and mp.property_id = v_prop.id
      left join public.profiles pr on pr.id = m.user_id
      left join public.wa_pg_access a on a.property_id = v_prop.id and a.role = 'warden' and a.user_id = m.user_id
      left join public.wa_identities i on i.user_id = m.user_id
      where m.org_id = v_prop.org_id and m.status = 'active' and m.role = 'warden'
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

-- The owner picks the one warden who can use WhatsApp for this PG, or nobody (null).
create or replace function public.set_wa_warden(p_property_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop public.properties;
  v_old  uuid;
begin
  -- The lock makes two choices at once wait for each other.
  select * into v_prop from public.properties where id = p_property_id for no key update;
  if v_prop.id is null or not public.auth_is_owner(v_prop.org_id) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  select user_id into v_old from public.wa_pg_access where property_id = v_prop.id and role = 'warden';
  if v_old is not distinct from p_user_id then
    return;
  end if;
  delete from public.wa_pg_access where property_id = v_prop.id and role = 'warden';
  if p_user_id is not null then
    insert into public.wa_pg_access (org_id, property_id, role, user_id)
    values (v_prop.org_id, v_prop.id, 'warden', p_user_id);
  end if;
  perform public.write_audit(v_prop.org_id, 'whatsapp.warden_changed', 'properties', v_prop.id,
    jsonb_build_object('from', v_old, 'to', p_user_id));
end;
$$;

-- A fresh 6-digit code, valid 10 minutes. Replaces an unused one.
create or replace function public.start_wa_link(p_property_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop public.properties;
  v_role public.membership_role;
  v_code text;
  v_hash text;
  v_exp  timestamptz := now() + interval '10 minutes';
begin
  select * into v_prop from public.properties where id = p_property_id;
  if v_prop.id is null or v_prop.id not in (select public.auth_property_ids(v_prop.org_id)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.property_settings s where s.property_id = v_prop.id and s.whatsapp_assistant) then
    raise exception 'WhatsApp isn''t switched on for this PG yet' using errcode = '55000';
  end if;
  select m.role into v_role from public.memberships m
  where m.org_id = v_prop.org_id and m.user_id = auth.uid() and m.status = 'active';
  if v_role = 'warden' and not exists (
       select 1 from public.wa_seats(auth.uid()) s where s.property_id = v_prop.id) then
    raise exception 'Ask the owner to choose you for WhatsApp first' using errcode = '55000';
  end if;
  if exists (select 1 from public.wa_identities where user_id = auth.uid() and wa_id is not null) then
    raise exception 'Your WhatsApp is already connected. Unlink it first to use another number.' using errcode = '23505';
  end if;

  perform pg_advisory_xact_lock(hashtext('wa_link_code:' || auth.uid()));
  delete from public.wa_link_codes
  where (user_id = auth.uid() and used_at is null) or expires_at < now() - interval '1 day';
  loop
    v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
    v_hash := public.wa_code_hash(v_code);
    insert into public.wa_link_codes (code_hash, user_id, org_id, property_id, expires_at)
    values (v_hash, auth.uid(), v_prop.org_id, v_prop.id, v_exp)
    on conflict (code_hash) do nothing;
    exit when found;
  end loop;
  return jsonb_build_object('code', v_code, 'expires_at', v_exp);
end;
$$;

-- A person disconnects their own phone, for all their PGs. Page: the PG they are looking at.
drop function public.unlink_wa(uuid);
create function public.unlink_wa(p_property_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id  uuid;
begin
  select org_id into v_org from public.properties where id = p_property_id;
  if v_org is null or p_property_id not in (select public.auth_property_ids(v_org)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  delete from public.wa_link_codes where user_id = auth.uid() and used_at is null;
  update public.wa_identities
  set wa_id = null, linked_at = null, active_property_id = null
  where user_id = auth.uid() and wa_id is not null
  returning id into v_id;
  if v_id is null then
    raise exception 'Link not found' using errcode = 'P0002';
  end if;
  -- A warden's place is the owner's choice, so it stays.
  delete from public.wa_pg_access where user_id = auth.uid() and role = 'owner';
  perform public.write_audit(v_org, 'whatsapp.unlinked', 'wa_identities', v_id);
end;
$$;

revoke execute on function public.set_wa_warden(uuid, uuid) from public, anon;
revoke execute on function public.unlink_wa(uuid) from public, anon;
grant execute on function public.set_wa_warden(uuid, uuid) to authenticated;
grant execute on function public.unlink_wa(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Webhook
-- ---------------------------------------------------------------------------

-- Records one inbound message (once) and links a code. Returns what the webhook should do:
--   duplicate | linked | link_failed | link_limited | number_taken | known | paused | unknown
create or replace function public.wa_inbound(p_key text, p_wa_id text, p_message_id text, p_kind text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_link public.wa_link_codes;
  v_id   public.wa_identities;
  v_seat record;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_wa_id is null or p_wa_id !~ '^[1-9][0-9]{7,14}$' or coalesce(p_message_id, '') = '' then
    raise exception 'Bad message' using errcode = '22023';
  end if;
  if p_kind not in ('text', 'button', 'other') then
    raise exception 'Bad message kind' using errcode = '22023';
  end if;
  -- One phone's messages one at a time: covers Meta delivering the same message twice at once.
  perform pg_advisory_xact_lock(hashtext('wa_inbound:' || p_wa_id));
  if exists (select 1 from public.wa_messages where wa_message_id = p_message_id) then
    return jsonb_build_object('result', 'duplicate');
  end if;

  -- A link code: "LINK 123456" (or just the six digits).
  v_code := substring(p_body from '^\s*(?:[Ll][Ii][Nn][Kk]\s*)?([0-9]{6})\s*$');
  if p_kind = 'text' and v_code is not null then
    -- Guessing guard: 5 failures an hour per number, 30 an hour in all.
    if (select count(*) from public.wa_messages
        where wa_id = p_wa_id and kind = 'link_failed' and created_at > now() - interval '1 hour') >= 5
       or (select count(*) from public.wa_messages
           where kind = 'link_failed' and created_at > now() - interval '1 hour') >= 30 then
      insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
      return jsonb_build_object('result', 'link_limited');
    end if;

    select * into v_link from public.wa_link_codes
    where code_hash = public.wa_code_hash(v_code) and used_at is null and expires_at > now()
    for update;
    if v_link.user_id is not null then
      select * into v_id from public.wa_identities where wa_id = p_wa_id for update;
      if v_id.user_id <> v_link.user_id then
        if exists (select 1 from public.wa_seats(v_id.user_id)) then
          insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
          return jsonb_build_object('result', 'number_taken');
        end if;
        -- Left behind by someone who no longer has any PG: the sender holds the phone now.
        update public.wa_identities set wa_id = null, linked_at = null, active_property_id = null where id = v_id.id;
      end if;
      perform public.wa_take_owner_seats(v_link.user_id);
    end if;
    select s.* into v_seat from public.wa_seats(v_link.user_id) s
    where s.property_id = v_link.property_id and s.enabled;
    if v_link.user_id is null or v_seat.property_id is null then
      insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
      return jsonb_build_object('result', 'link_failed');
    end if;

    insert into public.wa_identities as i (user_id, wa_id, linked_at, active_property_id, consent_at)
    values (v_link.user_id, p_wa_id, now(), v_seat.property_id, v_link.created_at)
    on conflict (user_id) do update
      set wa_id = excluded.wa_id, linked_at = excluded.linked_at, alerts_on = true,
          active_property_id = excluded.active_property_id, consent_at = excluded.consent_at
    returning * into v_id;
    update public.wa_link_codes set used_at = now() where code_hash = v_link.code_hash;
    insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, wa_message_id, kind)
    values ('in', p_wa_id, v_seat.org_id, v_seat.property_id, v_id.id, p_message_id, 'link');
    insert into public.audit_log (org_id, actor_id, action, entity, entity_id, details, channel)
    values (v_seat.org_id, v_id.user_id, 'whatsapp.linked', 'wa_identities', v_id.id,
            jsonb_build_object('role', v_seat.role), 'whatsapp');
    return jsonb_build_object('result', 'linked', 'pg_name', v_seat.pg_name, 'role', v_seat.role);
  end if;

  select * into v_id from public.wa_identities where wa_id = p_wa_id;
  -- The PG they last used, unless it is paused and another one isn't.
  select s.* into v_seat from public.wa_seats(v_id.user_id) s
  order by s.enabled desc, s.is_current desc, s.property_id limit 1;
  if v_seat.property_id is not null then
    insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, wa_message_id, kind, body)
    values ('in', p_wa_id, v_seat.org_id, v_seat.property_id, v_id.id, p_message_id, p_kind, left(p_body, 4096));
    if v_seat.enabled then
      return jsonb_build_object('result', 'known', 'identity_id', v_id.id, 'role', v_seat.role,
                                'property_id', v_seat.property_id, 'pg_name', v_seat.pg_name);
    end if;
    return jsonb_build_object('result', 'paused', 'pg_name', v_seat.pg_name);
  end if;

  -- Unknown (or no longer has a PG): no text kept.
  insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, p_kind);
  return jsonb_build_object('result', 'unknown');
end;
$$;

-- Kept: Meta's 24-hour window, and one reply a day to an unknown number.
create or replace function public.wa_reserve_reply(p_key text, p_wa_id text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   public.wa_identities;
  v_seat record;
  v_msg  uuid;
  v_last uuid;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_body is null or length(p_body) not between 1 and 4096 then
    raise exception 'Bad reply' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('wa_reserve_reply:' || p_wa_id));

  select id into v_last from public.wa_messages
  where wa_id = p_wa_id and direction = 'in' and created_at > now() - interval '24 hours'
  order by created_at desc limit 1;
  if v_last is null then
    return jsonb_build_object('ok', false, 'reason', 'window_closed');
  end if;

  select * into v_id from public.wa_identities where wa_id = p_wa_id;
  select s.* into v_seat from public.wa_seats(v_id.user_id) s
  order by s.enabled desc, s.is_current desc, s.property_id limit 1;

  if v_seat.property_id is null and exists (
       select 1 from public.wa_messages
       where direction = 'out' and send_status <> 'failed' and wa_id = p_wa_id
         and property_id is null and created_at > now() - interval '24 hours') then
    return jsonb_build_object('ok', false, 'reason', 'daily_limit');
  end if;

  insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, kind, body, reply_to, send_status)
  values ('out', p_wa_id, v_seat.org_id, v_seat.property_id,
          case when v_seat.property_id is not null then v_id.id end, 'reply',
          case when v_seat.property_id is not null then p_body end, v_last, 'reserved')
  returning id into v_msg;
  return jsonb_build_object('ok', true, 'id', v_msg);
end;
$$;

create or replace function public.wa_set_alerts(p_key text, p_wa_id text, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.wa_identities set alerts_on = p_on where wa_id = p_wa_id;
  return found;
end;
$$;

create or replace function public.wa_claim_alerts(p_key text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- Too old to be news, or the person lost access, changed phone or said STOP since.
  update public.wa_messages m
  set send_status = 'failed', updated_at = now(),
      error = case when m.created_at < now() - interval '24 hours' then 'expired'
                   when m.attempts >= 3 then 'gave_up' else 'no_access' end
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved') and m.next_try_at <= now()
    and (m.created_at < now() - interval '24 hours' or m.attempts >= 3 or not exists (
      select 1 from public.wa_identities i
      cross join lateral public.wa_seats(i.user_id) s
      where i.id = m.identity_id and i.wa_id = m.wa_id and i.alerts_on
        and s.property_id = m.property_id and s.enabled));

  -- A claim whose sender died is free again after 5 minutes (next_try_at).
  with due as (
    select id from public.wa_messages
    where kind = 'alert' and send_status in ('queued', 'reserved') and next_try_at <= now()
    order by created_at limit least(greatest(coalesce(p_limit, 20), 1), 50)
    for update skip locked
  ), claimed as (
    update public.wa_messages m
    set send_status = 'reserved', attempts = m.attempts + 1, next_try_at = now() + interval '5 minutes', updated_at = now()
    from due where m.id = due.id
    returning m.id, m.wa_id, m.template, m.params, m.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'to', wa_id, 'template', template, 'params', params) order by created_at), '[]'::jsonb)
  into v_out from claimed;
  return v_out;
end;
$$;

-- p_event names what happened, so the same event, template and person never sends twice.
drop function public.wa_queue_alert(uuid, uuid, public.membership_role, text, jsonb);
create function public.wa_queue_alert(
  p_org_id uuid, p_property_id uuid, p_role public.membership_role, p_template text, p_event text, p_params jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.wa_messages
    (direction, wa_id, org_id, property_id, identity_id, kind, template, params, send_status, next_try_at, dedupe_key)
  select 'out', i.wa_id, s.org_id, s.property_id, i.id, 'alert', p_template,
         p_params || jsonb_build_object('pg', s.pg_name), 'queued', now(),
         p_template || ':' || p_event || ':' || i.user_id
  from public.wa_pg_access a
  join public.wa_identities i on i.user_id = a.user_id
  cross join lateral public.wa_seats(a.user_id) s
  where a.org_id = p_org_id and a.property_id = p_property_id and a.role = p_role
    and s.property_id = a.property_id and s.enabled
    and i.wa_id is not null and i.alerts_on
    and i.user_id is distinct from auth.uid()   -- not to the person who did it
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.wa_queue_alert(uuid, uuid, public.membership_role, text, text, jsonb) from public, anon, authenticated;

create or replace function public.wa_alert_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_params jsonb;
begin
  case tg_table_name
    when 'payments' then
      perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_payment_waiting', new.id::text,
        jsonb_build_object('name', public.wa_resident_name(new.tenancy_id), 'amount', new.amount));
    when 'cash_handovers' then
      select jsonb_build_object('count', count(*), 'amount', coalesce(sum(p.amount), 0)) into v_params
      from public.payments p where p.handover_id = new.id;
      perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_cash_handover', new.id::text, v_params);
    when 'rate_decisions' then
      perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_rate_waiting', new.id::text,
        jsonb_build_object('name', public.wa_resident_name(new.tenancy_id), 'amount', new.offered_rent));
    when 'tenancies' then
      -- Asking again later is a new event, even for the same date.
      perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_notice_waiting',
        new.id || ':' || new.notice_request_on || ':' || coalesce(extract(epoch from new.notice_requested_at)::text, ''),
        jsonb_build_object('name', public.wa_resident_name(new.id), 'date', new.notice_request_on));
    when 'complaints' then
      v_params := jsonb_build_object('name', public.wa_resident_name(new.tenancy_id), 'category', new.category);
      if new.raised_by_role <> 'warden'
         and public.wa_queue_alert(new.org_id, new.property_id, 'warden', 'dd_complaint_new', new.id::text, v_params) = 0 then
        perform public.wa_queue_alert(new.org_id, new.property_id, 'owner', 'dd_complaint_new', new.id::text, v_params);
      end if;
  end case;
  return null;
exception when others then
  -- An alert must never stop a payment, notice or complaint from being saved.
  raise warning 'wa alert not queued: %', sqlstate;
  return null;
end;
$$;

drop function public.wa_has_access(uuid, uuid, uuid, public.membership_role);
