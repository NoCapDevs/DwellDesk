-- WhatsApp task 4: connecting a phone. Spec: docs/specs/2026-12-26-wa-task-4-linking/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(18);

delete from vault.secrets where name = 'wa_webhook_key';
select vault.create_secret('test-wa-key-0123456789abcdef0123456789', 'wa_webhook_key');

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner@w.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e2', 'warden@w.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e3', 'warden2@w.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e4', 'other@w.test',   now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.k() returns text language sql as $$ select 'test-wa-key-0123456789abcdef0123456789' $$;
create function pg_temp.msg(p_from text, p_id text, p_body text) returns text language plpgsql security definer as $$
begin
  if public.wa_receive('test-wa-key-0123456789abcdef0123456789',
       jsonb_build_array(jsonb_build_object('id', p_id, 'from', p_from, 'kind', 'text', 'body', p_body))) = 0 then
    return 'duplicate';
  end if;
  return (select outcome ->> 'result' from public.wa_messages where wa_message_id = p_id);
end;
$$;

create function pg_temp.st(p_user uuid) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.as_user(p_user);
  v := public.wa_link_status(current_setting('t.p1')::uuid);
  perform set_config('role', 'postgres', true);
  return v;
end;
$$;
create function pg_temp.code(p_user uuid) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_user);
  v := public.start_wa_link(current_setting('t.p1')::uuid) ->> 'code';
  perform set_config('role', 'postgres', true);
  return v;
end;
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.org', public.create_organization('Lotus PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Andheri', 'Mumbai', null)::text, true);
set local role postgres;
insert into public.memberships (org_id, user_id, role) values
  (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000e2', 'warden'),
  (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000e3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.org_id = current_setting('t.org')::uuid and m.role = 'warden';

-- ---------- who is asked to connect ----------
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e1'), '{"connected": false, "number_end": null, "ask": false}'::jsonb, 'not asked while WhatsApp is off for the PG');
insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  values (current_setting('t.p1')::uuid, current_setting('t.org')::uuid, true)
  on conflict (property_id) do update set whatsapp_assistant = true;
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e1') ->> 'ask', 'true', 'the owner is asked once it is on');
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e2') ->> 'ask', 'false', 'a warden is not, until chosen');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.set_wa_warden(current_setting('t.p1')::uuid, '00000000-0000-0000-0000-0000000000e2');
set local role postgres;
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e2') ->> 'ask', 'true', 'the chosen warden is asked');
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e3') ->> 'ask', 'false', 'the other warden is not');

-- ---------- only your own, only your PG ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select throws_ok(format($$ select public.wa_link_status(%L) $$, current_setting('t.p1')), 'P0002', 'PG not found', 'an outsider learns nothing');
set local role anon;
select throws_ok(format($$ select public.wa_link_status(%L) $$, current_setting('t.p1')), '42501', null, 'needs sign-in');
set local role postgres;

-- ---------- connecting ----------
select set_config('t.code', pg_temp.code('00000000-0000-0000-0000-0000000000e1'), true);
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e1') ->> 'connected', 'false', 'a code alone does not connect');
update public.wa_link_codes set created_at = now() - interval '42 seconds' where user_id = '00000000-0000-0000-0000-0000000000e1';
select is(pg_temp.msg('919700000501', 'l1', 'LINK ' || current_setting('t.code')), 'linked', 'the message connects');
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e1'), '{"connected": true, "number_end": "501", "ask": false}'::jsonb, 'the page sees it, and the card goes');
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e2'), '{"connected": false, "number_end": null, "ask": true}'::jsonb, 'the warden sees only their own state');
select is((select details from public.audit_log where org_id = current_setting('t.org')::uuid and action = 'whatsapp.linked'),
  '{"role": "owner", "seconds": 42}'::jsonb, 'the audit entry has the seconds, and no number');

-- ---------- an old code ----------
select set_config('t.code', pg_temp.code('00000000-0000-0000-0000-0000000000e2'), true);
update public.wa_link_codes set expires_at = now() - interval '1 second' where user_id = '00000000-0000-0000-0000-0000000000e2';
select is(pg_temp.msg('919700000502', 'l2', 'LINK ' || current_setting('t.code')), 'link_failed', 'an expired code does not connect');
select is(pg_temp.msg('919700000502', 'l3', 'LINK ' || pg_temp.code('00000000-0000-0000-0000-0000000000e2')), 'linked', 'a new one does');

-- ---------- disconnecting on purpose ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.unlink_wa(current_setting('t.p1')::uuid);
set local role postgres;
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e1'), '{"connected": false, "number_end": null, "ask": false}'::jsonb, 'they are not asked again');
select is(pg_temp.msg('919700000501', 'l4', 'LINK ' || pg_temp.code('00000000-0000-0000-0000-0000000000e1')), 'linked', 'but can connect again');
select is((select disconnected_at from public.wa_identities where user_id = '00000000-0000-0000-0000-0000000000e1'), null, 'which clears it');
-- The phone went to someone else: not their choice, so they are asked.
update public.wa_identities set wa_id = null, linked_at = null, active_property_id = null where user_id = '00000000-0000-0000-0000-0000000000e2';
select is(pg_temp.st('00000000-0000-0000-0000-0000000000e2') ->> 'ask', 'true', 'someone who lost their number is asked again');

select * from finish();
rollback;
