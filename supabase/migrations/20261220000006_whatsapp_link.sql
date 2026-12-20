-- WhatsApp assistant pilot, week 1 (roadmap 1.23): linking numbers and the webhook's tables.
-- Spec: docs/specs/2026-12-20-whatsapp-assistant/spec.md

-- Switched on by the team for pilot PGs only; also the kill switch. No update grant to the app.
alter table public.property_settings add column whatsapp_assistant boolean not null default false;

create type public.wa_link_status as enum ('pending', 'active', 'unlinked');

-- ---------------------------------------------------------------------------
-- One row per link attempt: a person's number for one PG. Pending rows hold a hashed
-- 10-minute code; active rows hold the WhatsApp number (country code first, no +).
-- ---------------------------------------------------------------------------
create table public.wa_identities (
  id               uuid primary key default public.uuid_v7(),
  org_id           uuid not null,
  property_id      uuid not null,
  user_id          uuid not null references auth.users (id),
  role             public.membership_role not null,
  wa_id            text check (wa_id is null or wa_id ~ '^[1-9][0-9]{7,14}$'),
  code_hash        text,
  code_expires_at  timestamptz,
  status           public.wa_link_status not null default 'pending',
  linked_at        timestamptz,
  unlinked_at      timestamptz,
  created_at       timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  check (status <> 'pending'  or (code_hash is not null and code_expires_at is not null and wa_id is null)),
  check (status <> 'active'   or (code_hash is null and wa_id is not null and linked_at is not null)),
  check (status <> 'unlinked' or (code_hash is null and unlinked_at is not null))
);
create unique index wa_identities_number_idx on public.wa_identities (wa_id) where status = 'active';
create unique index wa_identities_slot_idx on public.wa_identities (property_id, role) where status = 'active';
create unique index wa_identities_person_idx on public.wa_identities (property_id, user_id)
  where status in ('pending', 'active');
create unique index wa_identities_code_idx on public.wa_identities (code_hash) where status = 'pending';

revoke all on public.wa_identities from anon, authenticated;
grant select (id, org_id, property_id, user_id, role, wa_id, status, code_expires_at, linked_at, unlinked_at, created_at)
  on public.wa_identities to authenticated;   -- never the code hash
alter table public.wa_identities enable row level security;
alter table public.wa_identities force row level security;
create policy wa_identities_select on public.wa_identities for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.memberships m
      where m.org_id = wa_identities.org_id and m.user_id = auth.uid()
        and m.status = 'active' and m.role = 'owner'
    )
  );

-- ---------------------------------------------------------------------------
-- Every message in and out. Text is kept for linked people only (the team reviews the
-- pilot's conversations); unknown numbers' text is never stored.
-- ---------------------------------------------------------------------------
create table public.wa_messages (
  id             uuid primary key default public.uuid_v7(),
  direction      text not null check (direction in ('in', 'out')),
  wa_id          text not null check (wa_id ~ '^[1-9][0-9]{7,14}$'),
  org_id         uuid,
  property_id    uuid,
  identity_id    uuid references public.wa_identities (id),
  wa_message_id  text unique check (wa_message_id is null or length(wa_message_id) <= 200),
  kind           text not null check (kind in ('text', 'button', 'other', 'link', 'link_failed', 'reply')),
  body           text check (body is null or length(body) <= 4096),
  reply_to       uuid references public.wa_messages (id),
  send_status    text check (send_status in ('reserved', 'sent', 'failed')),
  created_at     timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  check ((org_id is null) = (property_id is null)),
  check ((direction = 'out') = (send_status is not null)),
  check (direction = 'in' or kind = 'reply'),
  check (identity_id is not null or body is null)
);
create index wa_messages_number_idx on public.wa_messages (wa_id, direction, created_at desc);
create index wa_messages_property_idx on public.wa_messages (property_id, direction, created_at desc);

revoke all on public.wa_messages from anon, authenticated;
grant select on public.wa_messages to authenticated;
alter table public.wa_messages enable row level security;
alter table public.wa_messages force row level security;
create policy wa_messages_select on public.wa_messages for select to authenticated
  using (
    property_id is not null
    and exists (
      select 1 from public.memberships m
      where m.org_id = wa_messages.org_id and m.user_id = auth.uid()
        and m.status = 'active' and m.role = 'owner'
    )
  );

-- ---------------------------------------------------------------------------
-- Confirm cards (week 5). A write tool only creates one of these; the Confirm tap runs it.
-- ---------------------------------------------------------------------------
create table public.wa_pending_actions (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  identity_id  uuid not null references public.wa_identities (id),
  kind         text not null check (kind ~ '^[a-z_]{1,40}$'),
  payload      jsonb not null default '{}'::jsonb,
  summary      text not null check (length(summary) between 1 and 1024),
  expires_at   timestamptz not null,
  status       text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled', 'expired')),
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  check ((status = 'pending') = (decided_at is null))
);

revoke all on public.wa_pending_actions from anon, authenticated;
grant select on public.wa_pending_actions to authenticated;
alter table public.wa_pending_actions enable row level security;
alter table public.wa_pending_actions force row level security;
create policy wa_pending_actions_select on public.wa_pending_actions for select to authenticated
  using (exists (
    select 1 from public.wa_identities i where i.id = wa_pending_actions.identity_id and i.user_id = auth.uid()
  ));

-- ---------------------------------------------------------------------------
-- Helpers (not callable by the app)
-- ---------------------------------------------------------------------------
create or replace function public.wa_code_hash(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest('dwelldesk-wa-link:' || p_code, 'sha256'), 'hex');
$$;

-- Does this person still have this PG, and is the assistant on for it?
create or replace function public.wa_has_access(p_user_id uuid, p_org_id uuid, p_property_id uuid, p_role public.membership_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.property_settings s on s.property_id = p_property_id and s.org_id = p_org_id
    where m.org_id = p_org_id and m.user_id = p_user_id and m.status = 'active' and m.role = p_role
      and s.whatsapp_assistant
      and (m.role = 'owner' or exists (
        select 1 from public.membership_properties mp
        where mp.membership_id = m.id and mp.property_id = p_property_id))
  );
$$;

-- The webhook's key, kept in Supabase Vault as 'wa_webhook_key'.
create or replace function public.wa_key_ok(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(p_key) >= 32 and p_key = (
    select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'wa_webhook_key' limit 1
  ), false);
$$;

create or replace function public.wa_month_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
$$;

revoke execute on function public.wa_code_hash(text) from public, anon, authenticated;
revoke execute on function public.wa_has_access(uuid, uuid, uuid, public.membership_role) from public, anon, authenticated;
revoke execute on function public.wa_key_ok(text) from public, anon, authenticated;
revoke execute on function public.wa_month_start() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Web app (signed-in person)
-- ---------------------------------------------------------------------------

-- What the WhatsApp page shows for this PG.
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
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'role', i.role,
        'mine', i.user_id = auth.uid(),
        'status', i.status,
        'number_end', case when i.wa_id is null then null else right(i.wa_id, 3) end,
        'expires_at', i.code_expires_at,
        'linked_at', i.linked_at
      ) order by i.role, i.created_at)
      from public.wa_identities i
      where i.property_id = v_prop.id and i.status in ('pending', 'active')
        and (i.user_id = auth.uid() or v_role = 'owner')
        and (i.status = 'active' or (i.user_id = auth.uid() and i.code_expires_at > now()))
    ), '[]'::jsonb)
  );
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
  v_id   uuid;
  v_exp  timestamptz := now() + interval '10 minutes';
begin
  select * into v_prop from public.properties where id = p_property_id;
  if v_prop.id is null or v_prop.id not in (select public.auth_property_ids(v_prop.org_id)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  select m.role into v_role from public.memberships m
  where m.org_id = v_prop.org_id and m.user_id = auth.uid() and m.status = 'active';
  if not public.wa_has_access(auth.uid(), v_prop.org_id, v_prop.id, v_role) then
    raise exception 'WhatsApp isn''t switched on for this PG yet' using errcode = '55000';
  end if;
  if exists (select 1 from public.wa_identities i
             where i.property_id = v_prop.id and i.user_id = auth.uid() and i.status = 'active') then
    raise exception 'Your WhatsApp is already connected. Unlink it first to use another number.' using errcode = '23505';
  end if;
  if exists (select 1 from public.wa_identities i
             where i.property_id = v_prop.id and i.role = v_role and i.status = 'active') then
    raise exception 'Another %''s number is connected for this PG. Ask the owner to unlink it.', v_role
      using errcode = '23505';
  end if;

  -- One pending row per person and PG: drop the old code.
  update public.wa_identities
  set status = 'unlinked', code_hash = null, unlinked_at = now()
  where property_id = v_prop.id and user_id = auth.uid() and status = 'pending';

  loop
    v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
    v_hash := public.wa_code_hash(v_code);
    exit when not exists (select 1 from public.wa_identities where code_hash = v_hash and status = 'pending');
  end loop;

  insert into public.wa_identities (org_id, property_id, user_id, role, code_hash, code_expires_at)
  values (v_prop.org_id, v_prop.id, auth.uid(), v_role, v_hash, v_exp)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'code', v_code, 'expires_at', v_exp);
end;
$$;

-- The person, or the PG's owner, unlinks a number (or drops an unused code).
create or replace function public.unlink_wa(p_identity_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.wa_identities;
begin
  select * into v from public.wa_identities where id = p_identity_id and status in ('pending', 'active') for update;
  if v.id is null
     or v.property_id not in (select public.auth_property_ids(v.org_id))
     or (v.user_id <> auth.uid() and not exists (
           select 1 from public.memberships m
           where m.org_id = v.org_id and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')) then
    raise exception 'Link not found' using errcode = 'P0002';
  end if;
  update public.wa_identities
  set status = 'unlinked', code_hash = null, unlinked_at = now()
  where id = v.id;
  if v.status = 'active' then
    perform public.write_audit(v.org_id, 'whatsapp.unlinked', 'wa_identities', v.id,
      jsonb_build_object('role', v.role, 'own', v.user_id = auth.uid()));
  end if;
end;
$$;

revoke execute on function public.my_wa_links(uuid) from public, anon;
revoke execute on function public.start_wa_link(uuid) from public, anon;
revoke execute on function public.unlink_wa(uuid) from public, anon;
grant execute on function public.my_wa_links(uuid) to authenticated;
grant execute on function public.start_wa_link(uuid) to authenticated;
grant execute on function public.unlink_wa(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Webhook (anon key + WA_WEBHOOK_KEY). Each checks the key first.
-- ---------------------------------------------------------------------------

-- Records one inbound message (once) and links a code. Returns what the webhook should do:
--   duplicate | linked | link_failed | link_limited | number_taken | slot_taken | known | paused | unknown
create or replace function public.wa_inbound(p_key text, p_wa_id text, p_message_id text, p_kind text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    public.wa_identities;
  v_code  text;
  v_pg    text;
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
  -- Meta can deliver the same message twice at once: handle copies one after the other.
  perform pg_advisory_xact_lock(hashtext('wa_inbound:' || p_message_id));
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

    select * into v_id from public.wa_identities
    where code_hash = public.wa_code_hash(v_code) and status = 'pending' and code_expires_at > now()
    for update;
    if v_id.id is null or not public.wa_has_access(v_id.user_id, v_id.org_id, v_id.property_id, v_id.role) then
      insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
      return jsonb_build_object('result', 'link_failed');
    end if;
    if exists (select 1 from public.wa_identities where wa_id = p_wa_id and status = 'active') then
      insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
      return jsonb_build_object('result', 'number_taken');
    end if;
    if exists (select 1 from public.wa_identities
               where property_id = v_id.property_id and role = v_id.role and status = 'active') then
      insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
      return jsonb_build_object('result', 'slot_taken');
    end if;

    update public.wa_identities
    set status = 'active', wa_id = p_wa_id, code_hash = null, linked_at = now()
    where id = v_id.id;
    insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, wa_message_id, kind)
    values ('in', p_wa_id, v_id.org_id, v_id.property_id, v_id.id, p_message_id, 'link');
    insert into public.audit_log (org_id, actor_id, action, entity, entity_id, details)
    values (v_id.org_id, v_id.user_id, 'whatsapp.linked', 'wa_identities', v_id.id,
            jsonb_build_object('role', v_id.role, 'channel', 'whatsapp'));
    select name into v_pg from public.properties where id = v_id.property_id;
    return jsonb_build_object('result', 'linked', 'pg_name', v_pg, 'role', v_id.role);
  end if;

  select * into v_id from public.wa_identities where wa_id = p_wa_id and status = 'active';
  if v_id.id is not null and exists (
       select 1 from public.memberships m
       where m.org_id = v_id.org_id and m.user_id = v_id.user_id and m.status = 'active' and m.role = v_id.role) then
    select name into v_pg from public.properties where id = v_id.property_id;
    insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, wa_message_id, kind, body)
    values ('in', p_wa_id, v_id.org_id, v_id.property_id, v_id.id, p_message_id, p_kind, left(p_body, 4096));
    if public.wa_has_access(v_id.user_id, v_id.org_id, v_id.property_id, v_id.role) then
      return jsonb_build_object('result', 'known', 'identity_id', v_id.id, 'role', v_id.role,
                                'property_id', v_id.property_id, 'pg_name', v_pg);
    end if;
    return jsonb_build_object('result', 'paused', 'pg_name', v_pg);
  end if;

  -- Unknown (or removed from the PG): no text kept.
  insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, p_kind);
  return jsonb_build_object('result', 'unknown');
end;
$$;

-- Reserves one free reply, or says why not:
--   window_closed | daily_limit (unknown numbers: one a day) | pg_cap (450/PG/month)
--   | unknown_cap (50/month) | total_cap (950/month; Meta's free allowance is 1,000)
create or replace function public.wa_reserve_reply(p_key text, p_wa_id text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    public.wa_identities;
  v_known boolean;
  v_since timestamptz := public.wa_month_start();
  v_msg   uuid;
  v_last  uuid;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_body is null or length(p_body) not between 1 and 4096 then
    raise exception 'Bad reply' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('wa_reserve_reply'));

  select id into v_last from public.wa_messages
  where wa_id = p_wa_id and direction = 'in' and created_at > now() - interval '24 hours'
  order by created_at desc limit 1;
  if v_last is null then
    return jsonb_build_object('ok', false, 'reason', 'window_closed');
  end if;

  select * into v_id from public.wa_identities where wa_id = p_wa_id and status = 'active';
  v_known := v_id.id is not null and exists (
    select 1 from public.memberships m
    where m.org_id = v_id.org_id and m.user_id = v_id.user_id and m.status = 'active' and m.role = v_id.role);

  if (select count(*) from public.wa_messages where direction = 'out' and send_status <> 'failed' and created_at >= v_since) >= 950 then
    return jsonb_build_object('ok', false, 'reason', 'total_cap');
  end if;
  if v_known then
    if (select count(*) from public.wa_messages
        where direction = 'out' and send_status <> 'failed' and property_id = v_id.property_id and created_at >= v_since) >= 450 then
      return jsonb_build_object('ok', false, 'reason', 'pg_cap');
    end if;
  else
    if exists (select 1 from public.wa_messages
               where direction = 'out' and send_status <> 'failed' and wa_id = p_wa_id
                 and property_id is null and created_at > now() - interval '24 hours') then
      return jsonb_build_object('ok', false, 'reason', 'daily_limit');
    end if;
    if (select count(*) from public.wa_messages
        where direction = 'out' and send_status <> 'failed' and property_id is null and created_at >= v_since) >= 50 then
      return jsonb_build_object('ok', false, 'reason', 'unknown_cap');
    end if;
  end if;

  insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, kind, body, reply_to, send_status)
  values ('out', p_wa_id,
          case when v_known then v_id.org_id end, case when v_known then v_id.property_id end,
          case when v_known then v_id.id end, 'reply',
          case when v_known then p_body end, v_last, 'reserved')
  returning id into v_msg;
  return jsonb_build_object('ok', true, 'id', v_msg);
end;
$$;

-- What happened to a reserved reply. A failed send gives its place back.
create or replace function public.wa_reply_result(p_key text, p_id uuid, p_wa_message_id text, p_sent boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.wa_messages
  set send_status = case when p_sent then 'sent' else 'failed' end,
      wa_message_id = case when p_sent then nullif(p_wa_message_id, '') end
  where id = p_id and direction = 'out' and send_status = 'reserved';
  if not found then
    raise exception 'Reply not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.wa_inbound(text, text, text, text, text) from public;
revoke execute on function public.wa_reserve_reply(text, text, text) from public;
revoke execute on function public.wa_reply_result(text, uuid, text, boolean) from public;
grant execute on function public.wa_inbound(text, text, text, text, text) to anon, authenticated;
grant execute on function public.wa_reserve_reply(text, text, text) to anon, authenticated;
grant execute on function public.wa_reply_result(text, uuid, text, boolean) to anon, authenticated;
