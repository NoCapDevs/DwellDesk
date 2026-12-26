-- WhatsApp assistant, task 7: menu, buttons and Change PG.
-- Spec: docs/specs/2026-12-26-wa-task-7-menu/spec.md

-- ---------------------------------------------------------------------------
-- Saving a message: the PG now comes from the button tapped, and changing PG happens here, under
-- the phone's lock, so the next message can't be saved under the old one.
-- ---------------------------------------------------------------------------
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
  v_pg   uuid;
  v_pgs  integer;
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

    -- With several PGs they are asked which one.
    select count(*) into v_pgs from public.wa_seats(v_link.user_id) s where s.enabled;
    insert into public.wa_identities as i (user_id, wa_id, linked_at, active_property_id, consent_at)
    values (v_link.user_id, p_wa_id, now(), case when v_pgs = 1 then v_seat.property_id end, v_link.created_at)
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
    return jsonb_build_object('result', 'linked', 'pg_name', v_seat.pg_name, 'role', v_seat.role,
                              'property_id', v_seat.property_id, 'pgs', v_pgs);
  end if;

  select * into v_id from public.wa_identities where wa_id = p_wa_id;
  select count(*) filter (where s.enabled) into v_pgs from public.wa_seats(v_id.user_id) s;

  -- Our own buttons end with the PG they were sent for: "menu:today@<PG>", or "pg:<PG>" to change.
  if p_kind = 'button' then
    v_pg := substring(p_body from '(?:^pg:|@)([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$')::uuid;
  end if;
  if v_pg is not null then
    select s.* into v_seat from public.wa_seats(v_id.user_id) s where s.property_id = v_pg;
    if v_seat.property_id is null and exists (select 1 from public.wa_seats(v_id.user_id)) then
      insert into public.wa_messages (direction, wa_id, identity_id, wa_message_id, kind)
      values ('in', p_wa_id, v_id.id, p_message_id, p_kind);
      return jsonb_build_object('result', 'stale');
    end if;
  else
    -- The PG they are using now; the only one, if that one is gone; otherwise they choose.
    select s.* into v_seat from public.wa_seats(v_id.user_id) s
    where (s.is_current and s.enabled) or v_pgs = 0 or (v_pgs = 1 and s.enabled)
    order by s.enabled desc, s.is_current desc, s.property_id limit 1;
    if v_seat.property_id is null and v_pgs > 1 then
      insert into public.wa_messages (direction, wa_id, identity_id, wa_message_id, kind, body)
      values ('in', p_wa_id, v_id.id, p_message_id, p_kind, left(p_body, 4096));
      return jsonb_build_object('result', 'choose');
    end if;
  end if;

  if v_seat.property_id is not null then
    -- What they type next is about the PG in the newest reply.
    if v_seat.enabled and not v_seat.is_current then
      update public.wa_identities set active_property_id = v_seat.property_id where id = v_id.id;
    end if;
    insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, wa_message_id, kind, body)
    values ('in', p_wa_id, v_seat.org_id, v_seat.property_id, v_id.id, p_message_id, p_kind, left(p_body, 4096));
    if v_seat.enabled then
      return jsonb_build_object('result', 'known', 'identity_id', v_id.id, 'role', v_seat.role,
                                'property_id', v_seat.property_id, 'pg_name', v_seat.pg_name, 'pgs', v_pgs);
    end if;
    return jsonb_build_object('result', 'paused', 'pg_name', v_seat.pg_name);
  end if;

  -- Unknown (or no longer has a PG): no text kept.
  insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, p_kind);
  return jsonb_build_object('result', 'unknown');
end;
$$;

-- ---------------------------------------------------------------------------
-- The PGs the sender of a claimed message can choose from.
-- ---------------------------------------------------------------------------
create function public.wa_pgs(p_key text, p_message_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'area', p.area, 'city', p.city)
                              order by p.name, p.id), '[]'::jsonb)
    from public.wa_messages m
    join public.wa_identities i on i.id = m.identity_id and i.wa_id = m.wa_id
    cross join lateral public.wa_seats(i.user_id) s
    join public.properties p on p.id = s.property_id
    where m.id = p_message_id and m.direction = 'in' and m.work_status = 'working' and s.enabled);
end;
$$;

revoke execute on function public.wa_pgs(text, uuid) from public;
grant execute on function public.wa_pgs(text, uuid) to anon, authenticated;
