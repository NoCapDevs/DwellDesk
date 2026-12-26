-- WhatsApp assistant week 1 (1.23). Spec: docs/specs/2026-12-20-whatsapp-assistant/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(48);

select is((select relforcerowsecurity from pg_class where oid = 'public.wa_identities'::regclass), true, 'identities: RLS forced');
select is((select relforcerowsecurity from pg_class where oid = 'public.wa_messages'::regclass), true, 'messages: RLS forced');
select is((select relforcerowsecurity from pg_class where oid = 'public.wa_pending_actions'::regclass), true, 'pending actions: RLS forced');
select is(has_table_privilege('anon', 'public.wa_messages', 'select'), false, 'anon cannot read messages');
select is(has_table_privilege('authenticated', 'public.wa_link_codes', 'select'), false, 'nobody reads the code hash');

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
-- Replies to the newest message from that phone.
create function pg_temp.last(p_from text) returns uuid language sql security definer as $$
  select id from public.wa_messages where wa_id = p_from and direction = 'in' order by seq desc limit 1;
$$;
create function pg_temp.reserve(p_to text) returns text language sql as $$
  select coalesce(r ->> 'reason', 'ok') from (select public.wa_reserve_reply(pg_temp.k(), pg_temp.last(p_to), 'Hello') r) x;
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.org', public.create_organization('Lotus PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Andheri', 'Mumbai', null)::text, true);
select set_config('t.p2', public.create_property(current_setting('t.org')::uuid, 'Powai', 'Mumbai', null)::text, true);

select throws_ok(format($$ select public.start_wa_link(%L) $$, current_setting('t.p1')),
  '55000', 'WhatsApp isn''t switched on for this PG yet', 'only pilot PGs');

set local role postgres;
insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  values (current_setting('t.p1')::uuid, current_setting('t.org')::uuid, true)
  on conflict (property_id) do update set whatsapp_assistant = true;
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
insert into public.memberships (org_id, user_id, role) values
  (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000e2', 'warden'),
  (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000e3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id in ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e3');

-- ---------- codes ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.c_old', public.start_wa_link(current_setting('t.p1')::uuid) ->> 'code', true);
select set_config('t.c_own', public.start_wa_link(current_setting('t.p1')::uuid) ->> 'code', true);
select matches(current_setting('t.c_own'), '^[0-9]{6}$', 'a 6-digit code');
select set_config('role', 'postgres', true);
select is((select count(*)::int from public.wa_link_codes where user_id = '00000000-0000-0000-0000-0000000000e1' and used_at is null), 1,
  'a new code replaces the unused one');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select throws_ok(format($$ select public.start_wa_link(%L) $$, current_setting('t.p2')),
  '55000', 'WhatsApp isn''t switched on for this PG yet', 'per PG');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select throws_ok(format($$ select public.start_wa_link(%L) $$, current_setting('t.p1')),
  '55000', 'Ask the owner to choose you for WhatsApp first', 'a warden waits to be chosen');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.set_wa_warden(current_setting('t.p1')::uuid, '00000000-0000-0000-0000-0000000000e2');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select set_config('t.c_w1', public.start_wa_link(current_setting('t.p1')::uuid) ->> 'code', true);

-- ---------- webhook ----------
set local role anon;
select throws_ok($$ select public.wa_receive('wrong-key-0123456789abcdef0123456789', '[]') $$,
  '42501', 'Not allowed', 'webhook key checked');
select is(pg_temp.msg('919800000001', 'm1', 'LINK ' || current_setting('t.c_old')), 'link_failed', 'a replaced code does not work');
select is(pg_temp.msg('919800000001', 'm2', 'link ' || current_setting('t.c_own')), 'linked', 'owner links');
select is(pg_temp.msg('919800000001', 'm2', 'link ' || current_setting('t.c_own')), 'duplicate', 'Meta retries are ignored');
select is(pg_temp.msg('919800000001', 'm3', current_setting('t.c_w1')), 'number_taken', 'one number, one person');
select is(pg_temp.msg('919800000002', 'm4', current_setting('t.c_w1')), 'linked', 'warden links with just the digits');
select is(pg_temp.msg('919800000003', 'm5', 'LINK ' || current_setting('t.c_w1')), 'link_failed', 'a used code does not work again');
select is(pg_temp.msg('919800000001', 'm6', 'aaj ka kya hai'), 'known', 'linked owner is known');
select is(pg_temp.msg('919811111111', 'm7', 'hello who is this'), 'unknown', 'unknown number');

set local role postgres;
select is((select body from public.wa_messages where wa_message_id = 'm6'), 'aaj ka kya hai', 'a linked person''s text is kept');
select is((select body from public.wa_messages where wa_message_id = 'm7'), null, 'an unknown number''s text is not');
select is((select count(*)::int from public.audit_log where action = 'whatsapp.linked' and org_id = current_setting('t.org')::uuid), 2,
  'links are audited');

-- Guessing guard: 5 failures an hour per number.
set local role anon;
select pg_temp.msg('919822222222', 'g' || n, '000000') from generate_series(1, 5) n;
select is(pg_temp.msg('919822222222', 'g6', 'LINK 000001'), 'link_limited', 'guessing is limited');

-- ---------- replies ----------
select is(pg_temp.reserve('919800000001'), 'ok', 'reply to a linked person');
select is(pg_temp.reserve('919811111111'), 'ok', 'one reply to an unknown number');
select pg_temp.msg('919811111111', 'm7b', 'hello?');
select is(pg_temp.reserve('919811111111'), 'daily_limit', 'only one a day to an unknown number');
select pg_temp.msg('919833333333', 'm7c', 'hello');
set local role postgres;
update public.wa_messages set created_at = now() - interval '25 hours' where wa_message_id = 'm7c';
set local role anon;
select is(pg_temp.reserve('919833333333'), 'window_closed', 'no reply without a message in the last 24 hours');
select set_config('t.r', (public.wa_reserve_reply(pg_temp.k(), pg_temp.last('919800000002'), 'Linked') ->> 'id'), true);
select lives_ok(format($$ select public.wa_reply_result(%L, %L, 'wamid.1', true) $$, pg_temp.k(), current_setting('t.r')), 'send recorded');
select lives_ok(format($$ select public.wa_reply_result(%L, %L, 'wamid.2', false) $$, pg_temp.k(), current_setting('t.r')), 'a late result is no error');
select throws_ok(format($$ select public.wa_reply_result(%L, %L, 'wamid.2', true) $$, pg_temp.k(), gen_random_uuid()),
  'P0002', 'Reply not found', 'one for no reply is');

set local role postgres;
select is((select send_status || ' ' || wa_message_id from public.wa_messages where id = current_setting('t.r')::uuid), 'sent wamid.1', 'and changes nothing');
select is((select body from public.wa_messages where id = current_setting('t.r')::uuid), 'Linked', 'reply text kept for linked people');
insert into public.wa_messages (direction, wa_id, org_id, property_id, kind, send_status)
  select 'out', '919800000001', current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 'reply', 'sent'
  from generate_series(1, 450);
set local role anon;
select pg_temp.msg('919800000002', 'm7d', 'hi');
select is(pg_temp.reserve('919800000002'), 'ok', 'no monthly cap (26 Dec)');
set local role postgres;
delete from public.wa_messages where direction = 'out' and property_id = current_setting('t.p1')::uuid and body is null;

-- ---------- the web page ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select is((public.my_wa_links(current_setting('t.p1')::uuid) -> 'mine' ->> 'number_end'), '001', 'only the last 3 digits');
select is((select jsonb_agg(w -> 'number_end' order by w ->> 'user_id') from jsonb_array_elements(public.my_wa_links(current_setting('t.p1')::uuid) -> 'wardens') w),
  '["002", null]'::jsonb, 'owner sees the wardens and the chosen one''s number');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select is(public.my_wa_links(current_setting('t.p1')::uuid) -> 'wardens', '[]'::jsonb, 'a warden sees only their own');
select throws_ok($$ select 1 from public.wa_messages $$, '42501', null, 'app users cannot read conversations');
select throws_ok(format($$ select public.set_wa_warden(%L, null) $$, current_setting('t.p1')),
  'P0002', 'PG not found', 'a warden cannot change who has access');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select is((select count(*)::int from public.wa_pg_access where org_id = current_setting('t.org')::uuid), 0, 'other people see nothing');
select throws_ok(format($$ select public.my_wa_links(%L) $$, current_setting('t.p1')), 'P0002', 'PG not found', 'or open the page');

-- ---------- access is checked on every message ----------
set local role postgres;
update public.property_settings set whatsapp_assistant = false where property_id = current_setting('t.p1')::uuid;
set local role anon;
select is(pg_temp.msg('919800000001', 'm8', 'hi'), 'paused', 'kill switch pauses the PG');
set local role postgres;
update public.property_settings set whatsapp_assistant = true where property_id = current_setting('t.p1')::uuid;
update public.memberships set status = 'revoked' where user_id = '00000000-0000-0000-0000-0000000000e2';
set local role anon;
select is(pg_temp.msg('919800000002', 'm9', 'hi'), 'unknown', 'a removed warden is unknown on the next message');
set local role postgres;
update public.memberships set status = 'active' where user_id = '00000000-0000-0000-0000-0000000000e2';
set local role anon;
select is(pg_temp.msg('919800000002', 'm9b', 'hi'), 'unknown', 'coming back needs the owner to choose them again');

-- ---------- unlink ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select lives_ok(format($$ select public.unlink_wa(%L) $$, current_setting('t.p1')), 'the owner unlinks');
select is(public.my_wa_links(current_setting('t.p1')::uuid) -> 'mine', 'null'::jsonb, 'the page shows it');
set local role postgres;
select is((select count(*)::int from public.audit_log where action = 'whatsapp.unlinked' and org_id = current_setting('t.org')::uuid), 1,
  'unlinking is audited');
set local role anon;
select is(pg_temp.msg('919800000001', 'm10', 'hi'), 'unknown', 'an unlinked number is unknown');
-- The warden's old phone (they lost their place above) now belongs to the owner.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select set_config('t.c_o2', public.start_wa_link(current_setting('t.p1')::uuid) ->> 'code', true);
set local role anon;
select is(pg_temp.msg('919800000002', 'm11', current_setting('t.c_o2')), 'linked', 'a number left behind by someone with no PG can be used');

select * from finish();
rollback;
