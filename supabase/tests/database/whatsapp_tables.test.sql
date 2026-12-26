-- WhatsApp task 1: the five wa_ tables. Spec: docs/specs/2026-12-26-wa-task-1-tables/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(46);

-- ---------- closed tables ----------
select ok(relrowsecurity and relforcerowsecurity, relname || ': RLS on and forced')
from pg_class where oid in ('public.wa_identities'::regclass, 'public.wa_pg_access'::regclass,
  'public.wa_link_codes'::regclass, 'public.wa_messages'::regclass, 'public.wa_pending_actions'::regclass);
select is(has_table_privilege('anon', 'public.' || t, 'select, insert, update, delete')
          or has_any_column_privilege('anon', 'public.' || t, 'select'), false, t || ': closed to anon')
from unnest(array['wa_identities', 'wa_pg_access', 'wa_link_codes', 'wa_messages', 'wa_pending_actions']) t;
select is(has_table_privilege('authenticated', 'public.' || t, 'select, insert, update, delete')
          or has_any_column_privilege('authenticated', 'public.' || t, 'select'), false, t || ': closed to app users')
from unnest(array['wa_identities', 'wa_link_codes', 'wa_messages', 'wa_pending_actions']) t;
select is(has_table_privilege('authenticated', 'public.wa_pg_access', 'insert, update, delete'), false, 'access rows: read only');
select is(has_function_privilege('authenticated', 'public.wa_purge_old_text()', 'execute'), false, 'app users cannot run the clean-up');

-- ---------- people ----------
delete from vault.secrets where name = 'wa_webhook_key';
select vault.create_secret('test-wa-key-0123456789abcdef0123456789', 'wa_webhook_key');
insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, x || '@t.test', now(), 'authenticated', 'authenticated'
from unnest(array['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) x;
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.p(n text) returns uuid language sql as $$ select current_setting('t.' || n)::uuid $$;
create function pg_temp.msg(p_from text, p_id text, p_body text) returns jsonb language plpgsql security definer as $$
begin
  if public.wa_receive('test-wa-key-0123456789abcdef0123456789',
       jsonb_build_array(jsonb_build_object('id', p_id, 'from', p_from, 'kind', 'text', 'body', p_body))) = 0 then
    return '{"result": "duplicate"}';
  end if;
  return (select outcome from public.wa_messages where wa_message_id = p_id);
end;
$$;
create function pg_temp.warden_of(p uuid) returns uuid language sql as $$
  select user_id from public.wa_pg_access where property_id = p and role = 'warden';
$$;

-- c1 owns A1 and A2; c5 owns B1. Wardens: c2, c3 at A1; c4 at A2.
select pg_temp.as_user('c1');
select set_config('t.org', public.create_organization('A')::text, true);
select set_config('t.a1', public.create_property(pg_temp.p('org'), 'A1', 'Mumbai', null)::text, true);
select set_config('t.a2', public.create_property(pg_temp.p('org'), 'A2', 'Mumbai', null)::text, true);
select pg_temp.as_user('c5');
select set_config('t.orgb', public.create_organization('B')::text, true);
select set_config('t.b1', public.create_property(pg_temp.p('orgb'), 'B1', 'Pune', null)::text, true);
select pg_temp.as_admin();
insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  select id, org_id, true from public.properties where id in (pg_temp.p('a1'), pg_temp.p('a2'), pg_temp.p('b1'))
  on conflict (property_id) do update set whatsapp_assistant = true;
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
insert into public.memberships (org_id, user_id, role)
  select pg_temp.p('org'), pg_temp.u(x), 'warden' from unnest(array['c2', 'c3', 'c4']) x;
insert into public.membership_properties (org_id, membership_id, property_id)
  select org_id, id, case when user_id = pg_temp.u('c4') then pg_temp.p('a2') else pg_temp.p('a1') end
  from public.memberships where org_id = pg_temp.p('org') and role = 'warden';

-- ---------- choosing the warden ----------
select pg_temp.as_user('c1');
select lives_ok($$ select public.set_wa_warden(pg_temp.p('a1'), pg_temp.u('c2')) $$, 'the owner picks a warden');
select throws_ok($$ select public.set_wa_warden(pg_temp.p('a1'), pg_temp.u('c4')) $$, '22023',
  'That person isn''t the warden of this PG', 'not a warden of another PG');
select throws_ok($$ select public.set_wa_warden(pg_temp.p('a1'), pg_temp.u('c6')) $$, '22023',
  'That person isn''t the warden of this PG', 'not an outsider');
select throws_ok($$ select public.set_wa_warden(pg_temp.p('a1'), pg_temp.u('c1')) $$, '22023',
  'That person isn''t the warden of this PG', 'not the owner');
select is(pg_temp.warden_of(pg_temp.p('a1')), pg_temp.u('c2'), 'a refused choice changes nothing');
select throws_ok($$ select public.set_wa_warden(pg_temp.p('b1'), null) $$, 'P0002', 'PG not found', 'not another owner''s PG');

-- ---------- the database's own limits, without the functions ----------
select pg_temp.as_admin();
select throws_ok($$ insert into public.wa_pg_access values (pg_temp.p('org'), pg_temp.p('a1'), 'warden', pg_temp.u('c3')) $$,
  '23505', null, 'a second warden is refused');
select lives_ok($$ insert into public.wa_pg_access values (pg_temp.p('org'), pg_temp.p('a1'), 'owner', pg_temp.u('c1')) $$, 'one owner');
insert into public.memberships (org_id, user_id, role) values (pg_temp.p('org'), pg_temp.u('c6'), 'owner');
select throws_ok($$ insert into public.wa_pg_access values (pg_temp.p('org'), pg_temp.p('a1'), 'owner', pg_temp.u('c6')) $$,
  '23505', null, 'a second owner is refused');
select throws_ok($$ update public.wa_pg_access set user_id = pg_temp.u('c5') where property_id = pg_temp.p('a1') and role = 'owner' $$,
  '22023', null, 'nor can a row be changed to an outsider');
delete from public.memberships where user_id = pg_temp.u('c6');

-- ---------- one phone for two PGs ----------
select pg_temp.as_user('c1');
select set_config('t.c1', public.start_wa_link(pg_temp.p('a2')) ->> 'code', true);
select pg_temp.as_user('c2');
select set_config('t.c2', public.start_wa_link(pg_temp.p('a1')) ->> 'code', true);
set local role anon;
select is(pg_temp.msg('919600000001', 't1', current_setting('t.c1')) ->> 'pg_name', 'A2', 'linked from the PG they were looking at');
select is(pg_temp.msg('919600000001', 't2', 'hi') ->> 'result', 'choose', 'with several PGs they are asked which one (task 7)');
select is(pg_temp.msg('919600000002', 't3', current_setting('t.c2')) ->> 'result', 'linked', 'the chosen warden links');
select pg_temp.as_admin();
select is((select count(*)::int from public.wa_pg_access where user_id = pg_temp.u('c1') and role = 'owner'), 2, 'one phone covers both PGs');
select throws_ok($$ insert into public.wa_identities (user_id, wa_id, linked_at, consent_at) values (pg_temp.u('c3'), '919600000001', now(), now()) $$,
  '23505', null, 'a phone cannot belong to two people');
select throws_ok($$ insert into public.wa_identities (user_id, wa_id, linked_at, consent_at) values (pg_temp.u('c1'), '919600000009', now(), now()) $$,
  '23505', null, 'nor a person have two phones');
select is((select channel from public.audit_log where action = 'whatsapp.linked' and actor_id = pg_temp.u('c1')), 'whatsapp', 'audited as done on WhatsApp');
select is((select distinct channel from public.audit_log where action = 'whatsapp.warden_changed' and org_id = pg_temp.p('org')), 'web', 'the choice as done on the web');
select pg_temp.as_user('c1');
select set_config('t.a3', public.create_property(pg_temp.p('org'), 'A3', 'Mumbai', null)::text, true);
select is((select count(*)::int from public.wa_pg_access where property_id = pg_temp.p('a3') and role = 'owner'), 1, 'a PG added later is covered');

-- ---------- who can read access rows ----------
select is((select count(*)::int from public.wa_pg_access), 4, 'the owner reads their own PGs'' rows');
select pg_temp.as_user('c5');
select is((select count(*)::int from public.wa_pg_access), 0, 'another owner reads none of them');
select pg_temp.as_user('c2');
select is((select count(*)::int from public.wa_pg_access), 0, 'nor does a warden');

-- ---------- losing access ----------
select pg_temp.as_admin();
insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, kind, template, params, send_status, next_try_at, dedupe_key)
  select 'out', wa_id, pg_temp.p('org'), pg_temp.p('a1'), id, 'alert', 'x', '{"name":"Asha"}', 'queued', now(), 'x:1'
  from public.wa_identities where user_id = pg_temp.u('c2');
select throws_ok($$ insert into public.wa_messages (direction, wa_id, kind, send_status, dedupe_key) values ('out', '919600000001', 'reply', 'sent', 'x:1') $$,
  '23505', null, 'the same event cannot be queued twice');
select pg_temp.msg('919600000002', 't3b', 'rent due');
select pg_temp.as_user('c1');
select public.set_wa_warden(pg_temp.p('a1'), pg_temp.u('c3'));
set local role anon;
select is(pg_temp.msg('919600000002', 't4', 'hi') ->> 'result', 'unknown', 'changing the warden cuts off the old one at once');
select pg_temp.as_admin();
update public.wa_messages set work_status = 'done' where work_status = 'waiting' and wa_message_id <> 't3b';
select is(public.wa_claim_inbound('test-wa-key-0123456789abcdef0123456789', 5) -> 0 -> 'outcome' ->> 'result', 'unknown',
  'also for a message already waiting');
select is((select error from public.wa_messages where dedupe_key = 'x:1'), 'no_access', 'and stops their waiting alert');
select pg_temp.as_user('c1');
select public.set_staff_properties((select id from public.memberships where user_id = pg_temp.u('c3')), array[pg_temp.p('a2')]);
select is(pg_temp.warden_of(pg_temp.p('a1')), null, 'taking the PG away ends their access');
select public.set_wa_warden(pg_temp.p('a2'), pg_temp.u('c4'));
select public.remove_staff((select id from public.memberships where user_id = pg_temp.u('c4')));
select is(pg_temp.warden_of(pg_temp.p('a2')), null, 'so does removing the warden');

-- ---------- codes, clean-up ----------
select public.set_wa_warden(pg_temp.p('a2'), pg_temp.u('c3'));
select pg_temp.as_user('c3');
select set_config('t.c3', public.start_wa_link(pg_temp.p('a2')) ->> 'code', true);
select pg_temp.as_admin();
update public.wa_link_codes set expires_at = now() - interval '1 second' where user_id = pg_temp.u('c3');
set local role anon;
select is(pg_temp.msg('919600000003', 't5', current_setting('t.c3')) ->> 'result', 'link_failed', 'an expired code does not work');
select pg_temp.as_admin();
update public.wa_messages set created_at = now() - interval '91 days' where wa_message_id = 't2' or dedupe_key = 'x:1';
select public.wa_purge_old_text();
select is((select count(*)::int from public.wa_messages where (wa_message_id = 't2' and body is null) or (dedupe_key = 'x:1' and params = '{}')), 2,
  'after 90 days the text and names are gone, the rows stay');

select * from finish();
rollback;
