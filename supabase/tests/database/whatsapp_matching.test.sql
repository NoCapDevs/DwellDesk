-- WhatsApp task 5: names and rooms for matching. Spec: docs/specs/2026-12-26-wa-task-5-matching/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

-- Local leftovers would be claimed too.
update public.wa_messages set work_status = 'done' where work_status is not null;
delete from vault.secrets where name = 'wa_webhook_key';
select vault.create_secret('test-wa-key-0123456789abcdef0123456789', 'wa_webhook_key');
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner@a.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'warden@a.test', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.k() returns text language sql as $$ select 'test-wa-key-0123456789abcdef0123456789' $$;
create function pg_temp.bed(p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = '101' and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;

-- Someone sends a message and the worker claims it; then what it may mention.
create function pg_temp.say(p_from text, p_id text) returns uuid language plpgsql security definer as $$
begin
  perform public.wa_receive(pg_temp.k(), jsonb_build_array(jsonb_build_object('id', p_id, 'from', p_from, 'kind', 'text', 'body', 'asha')));
  perform public.wa_claim_inbound(pg_temp.k(), 50);
  return (select id from public.wa_messages where wa_message_id = p_id);
end;
$$;
create function pg_temp.seen(p_id uuid) returns jsonb language sql as $$ select public.wa_people(pg_temp.k(), p_id) $$;
create function pg_temp.names(p_id uuid) returns text language sql as $$
  select string_agg(p ->> 'name' || ' ' || (p ->> 'room'), ', ' order by p ->> 'name') from jsonb_array_elements(pg_temp.seen(p_id) -> 'people') p;
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.org', public.create_organization('Alert PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Bandra', 'Mumbai', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
select set_config('t.t1', public.add_tenant(pg_temp.bed('A'), 'Asha Rao', '+919800000401', null, '2026-11-01', 900000)::text, true);
select set_config('t.t2', public.add_tenant(pg_temp.bed('B'), 'Bina Shah', '+919800000402', null, '2026-11-01', 800000)::text, true);

select pg_temp.as_admin();
insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  values (current_setting('t.p1')::uuid, current_setting('t.org')::uuid, true)
  on conflict (property_id) do update set whatsapp_assistant = true;
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000f2', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000f2';

insert into public.wa_identities (user_id, wa_id, linked_at, consent_at) values
  ('00000000-0000-0000-0000-0000000000f1', '919700000401', now(), now()),
  ('00000000-0000-0000-0000-0000000000f2', '919700000402', now(), now());
insert into public.wa_pg_access (org_id, property_id, role, user_id) values
  (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 'owner', '00000000-0000-0000-0000-0000000000f1'),
  (current_setting('t.org')::uuid, current_setting('t.p1')::uuid, 'warden', '00000000-0000-0000-0000-0000000000f2');

insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-0000000000f2', 'Suresh Patil')
  on conflict (id) do update set full_name = excluded.full_name;

set local role anon;
select throws_ok($$ select public.wa_people('nope', null) $$, '42501', 'Not allowed', 'needs the key');
select pg_temp.as_admin();

-- ---------- what it returns ----------
select set_config('t.m1', pg_temp.say('919700000401', 'p1')::text, true);
select is(pg_temp.names(current_setting('t.m1')::uuid), 'Asha Rao 101, Bina Shah 101', 'the residents and their rooms');
select is(pg_temp.seen(current_setting('t.m1')::uuid) -> 'rooms', '["101"]'::jsonb, 'the rooms');
select is(pg_temp.seen(current_setting('t.m1')::uuid) ->> 'warden', 'Suresh Patil', 'the chosen warden');
select is((select array_agg(distinct k order by k) from jsonb_array_elements(pg_temp.seen(current_setting('t.m1')::uuid) -> 'people') p, jsonb_object_keys(p) k),
  array['id', 'name', 'room'], 'nothing else about them: no phone number, rent or ID');

-- ---------- what the message was understood as ----------
select is(public.wa_inbound_done(pg_temp.k(), current_setting('t.m1')::uuid, 1, true, '', false, 'find_resident'), 'done', 'finished');
select is((select matched_as from public.wa_messages where wa_message_id = 'p1'), 'find_resident', 'and what it was understood as');
select is(pg_temp.seen(current_setting('t.m1')::uuid) -> 'people', '[]'::jsonb, 'no names once a message is finished');
select set_config('t.m2', pg_temp.say('919700000401', 'p2')::text, true);
select throws_ok(format($$ select public.wa_inbound_done(pg_temp.k(), %L, 1, true, '', false, 'Asha Rao') $$, current_setting('t.m2')),
  '23514', null, 'a name can not be stored there');
select public.wa_inbound_done(pg_temp.k(), current_setting('t.m2')::uuid, 1, true, '', false, '');
select is((select matched_as from public.wa_messages where wa_message_id = 'p2'), null, 'empty when not understood');

-- ---------- residents who left, and other PGs ----------
update public.bed_assignments set to_date = public.today_ist() - 1 where tenancy_id = current_setting('t.t2')::uuid;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.p2', public.create_property(current_setting('t.org')::uuid, 'Powai', 'Mumbai', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p2')::uuid, 'Floor 9', '[{"name":"901","beds":1}]'::jsonb);
select public.add_tenant((select id from public.beds where property_id = current_setting('t.p2')::uuid), 'Chetan Das', '+919800000403', null, '2026-11-01', 700000);
select pg_temp.as_admin();
insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  values (current_setting('t.p2')::uuid, current_setting('t.org')::uuid, true)
  on conflict (property_id) do update set whatsapp_assistant = true;
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
update public.wa_identities set active_property_id = current_setting('t.p1')::uuid where user_id = '00000000-0000-0000-0000-0000000000f1';
select set_config('t.m3', pg_temp.say('919700000401', 'p3')::text, true);
select is(pg_temp.names(current_setting('t.m3')::uuid), 'Asha Rao 101', 'not who left, and nobody from the owner''s other PG');
select public.wa_inbound_done(pg_temp.k(), current_setting('t.m3')::uuid, 1, true, '', false, '');
update public.wa_identities set active_property_id = current_setting('t.p2')::uuid where user_id = '00000000-0000-0000-0000-0000000000f1';
select is(pg_temp.names(pg_temp.say('919700000401', 'p4')), 'Chetan Das 901', 'after changing PG, that PG only');

-- ---------- access is checked again ----------
select set_config('t.m5', pg_temp.say('919700000402', 'p5')::text, true);
select is(pg_temp.names(current_setting('t.m5')::uuid), 'Asha Rao 101', 'the chosen warden');
delete from public.wa_pg_access where user_id = '00000000-0000-0000-0000-0000000000f2';
select is(pg_temp.seen(current_setting('t.m5')::uuid), '{"people": [], "rooms": [], "warden": null}'::jsonb, 'removed while the message waited: nothing');
select is(pg_temp.seen(pg_temp.say('919700000999', 'p6')), '{"people": [], "rooms": [], "warden": null}'::jsonb, 'an unknown number: nothing');

select * from finish();
rollback;
