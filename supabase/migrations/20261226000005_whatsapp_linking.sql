-- WhatsApp assistant, task 4: connecting a phone without reloads or help.
-- Spec: docs/specs/2026-12-26-wa-task-4-linking/spec.md

-- When someone disconnected on purpose, so the home page doesn't ask them again.
alter table public.wa_identities add column disconnected_at timestamptz;
update public.wa_identities set disconnected_at = now() where wa_id is null;

-- This person's own state: for the page's check every 3 seconds, and the home page card.
create function public.wa_link_status(p_property_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id  public.wa_identities;
begin
  select org_id into v_org from public.properties where id = p_property_id;
  if v_org is null or p_property_id not in (select public.auth_property_ids(v_org)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  select * into v_id from public.wa_identities where user_id = auth.uid();
  return jsonb_build_object(
    'connected', v_id.wa_id is not null,
    'number_end', right(v_id.wa_id, 3),
    'ask', v_id.wa_id is null and v_id.disconnected_at is null
      and exists (select 1 from public.property_settings s where s.property_id = p_property_id and s.whatsapp_assistant)
      and (public.auth_is_owner(v_org)
           or exists (select 1 from public.wa_seats(auth.uid()) s where s.property_id = p_property_id)));
end;
$$;
revoke execute on function public.wa_link_status(uuid) from public, anon;
grant execute on function public.wa_link_status(uuid) to authenticated;

-- As before, and remembers that it was on purpose.
create or replace function public.unlink_wa(p_property_id uuid)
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
  set wa_id = null, linked_at = null, active_property_id = null, disconnected_at = now()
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

-- As before; the audit entry gains the seconds from making the code to connecting.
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
          active_property_id = excluded.active_property_id, consent_at = excluded.consent_at,
          disconnected_at = null
    returning * into v_id;
    update public.wa_link_codes set used_at = now() where code_hash = v_link.code_hash;
    insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, wa_message_id, kind)
    values ('in', p_wa_id, v_seat.org_id, v_seat.property_id, v_id.id, p_message_id, 'link');
    insert into public.audit_log (org_id, actor_id, action, entity, entity_id, details, channel)
    values (v_seat.org_id, v_id.user_id, 'whatsapp.linked', 'wa_identities', v_id.id,
            jsonb_build_object('role', v_seat.role,
              'seconds', round(extract(epoch from now() - v_link.created_at))::integer), 'whatsapp');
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
