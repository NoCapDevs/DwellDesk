-- WhatsApp task 7: which PG a message is about, buttons and Change PG.
-- Spec: docs/specs/2026-12-26-wa-task-7-menu/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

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
  where r.name = split_part(p_label, '-', 1) and b.label = split_part(p_label, '-', 2) and b.org_id = current_setting('t.org')::uuid;
$$;

create function pg_temp.tn(n text) returns uuid language sql as $$ select current_setting('t.' || n)::uuid $$;
create function pg_temp.d(n integer) returns date language sql as $$ select public.today_ist() + n $$;

-- Several messages in one delivery: "result pg name", in order.
create function pg_temp.send(p_from text, variadic p_bodies text[]) returns text language plpgsql security definer as $$
declare v_first bigint := coalesce((select max(seq) from public.wa_messages), 0);
begin
  perform public.wa_receive(pg_temp.k(), (
    select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'from', p_from, 'body', b,
      'kind', case when b ~ '[:@]' then 'button' else 'text' end) order by o)
    from unnest(p_bodies) with ordinality x(b, o)));
  return (select string_agg(concat_ws(' ', m.outcome ->> 'result', p.name), ', ' order by m.seq)
          from public.wa_messages m left join public.properties p on p.id = m.property_id
          where m.seq > v_first and m.wa_id = p_from and m.direction = 'in');
end;
$$;
create function pg_temp.at(p_item text, p_pg text) returns text language sql as $$ select p_item || '@' || current_setting('t.' || p_pg) $$;
create function pg_temp.pg(p_pg text) returns text language sql as $$ select 'pg:' || current_setting('t.' || p_pg) $$;
create function pg_temp.link(p_user uuid, p_pg text) returns text language plpgsql as $$
declare v_code text;
begin
  perform pg_temp.as_user(p_user);
  v_code := public.start_wa_link(pg_temp.tn(p_pg)) ->> 'code';
  perform pg_temp.as_admin();
  return v_code;
end;
$$;
-- The newest message of a phone, claimed.
create function pg_temp.newest(p_from text) returns uuid language plpgsql security definer as $$
begin
  update public.wa_messages set work_status = 'done' where wa_id = p_from and work_status is not null
    and seq < (select max(seq) from public.wa_messages where wa_id = p_from and direction = 'in');
  perform public.wa_claim_inbound(pg_temp.k(), 50);
  return (select id from public.wa_messages where wa_id = p_from and direction = 'in' order by seq desc limit 1);
end;
$$;
create function pg_temp.on_off(p_pg text, p_on boolean) returns void language sql as $$
  update public.property_settings set whatsapp_assistant = p_on where property_id = pg_temp.tn(p_pg);
$$;

-- ---------- an owner with Bandra, Powai and Worli; a warden at Bandra; someone else's PG ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.org', public.create_organization('Menu PG')::text, true);
select set_config('t.a', public.create_property(pg_temp.tn('org'), 'Bandra', 'Mumbai', null)::text, true);
select set_config('t.b', public.create_property(pg_temp.tn('org'), 'Powai', 'Mumbai', null)::text, true);
select set_config('t.c', public.create_property(pg_temp.tn('org'), 'Worli', 'Mumbai', null)::text, true);
select pg_temp.as_admin();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f9', 'else@menu.test', now(), 'authenticated', 'authenticated');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f9');
select set_config('t.org9', public.create_organization('Else PG')::text, true);
select set_config('t.z', public.create_property(pg_temp.tn('org9'), 'Elsewhere', 'Pune', null)::text, true);
select pg_temp.as_admin();
insert into public.property_settings (property_id, org_id, whatsapp_assistant)
  select p.id, p.org_id, p.name <> 'Worli' from public.properties p where p.org_id in (pg_temp.tn('org'), pg_temp.tn('org9'))
  on conflict (property_id) do update set whatsapp_assistant = excluded.whatsapp_assistant;
update public.property_settings set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;
insert into public.memberships (org_id, user_id, role) values (pg_temp.tn('org'), '00000000-0000-0000-0000-0000000000f2', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, pg_temp.tn('a') from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000f2';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.set_wa_warden(pg_temp.tn('a'), '00000000-0000-0000-0000-0000000000f2');
select pg_temp.as_admin();
select set_config('t.code1', pg_temp.link('00000000-0000-0000-0000-0000000000f1', 'a'), true);
select set_config('t.code2', pg_temp.link('00000000-0000-0000-0000-0000000000f2', 'a'), true);

-- ---------- first time ----------
select is(pg_temp.send('919700000701', current_setting('t.code1')), 'linked Bandra', 'the owner connects');
select is((select active_property_id from public.wa_identities where user_id = '00000000-0000-0000-0000-0000000000f1'), null, 'with two PGs, none is chosen for them');
select is((select (outcome ->> 'pgs')::int from public.wa_messages where wa_id = '919700000701' order by seq desc limit 1), 2, 'and the reply knows to ask');
select is(pg_temp.send('919700000701', 'rent due', 'pgs:1'), 'choose, choose', 'nothing is answered until they choose');
select set_config('t.m1', pg_temp.newest('919700000701')::text, true);
select is(public.wa_pgs(pg_temp.k(), pg_temp.tn('m1')) #>> '{}',
  jsonb_build_array(jsonb_build_object('id', pg_temp.tn('a'), 'name', 'Bandra', 'area', null, 'city', 'Mumbai'),
                    jsonb_build_object('id', pg_temp.tn('b'), 'name', 'Powai', 'area', null, 'city', 'Mumbai')) #>> '{}',
  'the choice: only PGs that are switched on');
select is(pg_temp.send('919700000702', current_setting('t.code2')), 'linked Bandra', 'the warden connects');
select is((select active_property_id from public.wa_identities where user_id = '00000000-0000-0000-0000-0000000000f2'), pg_temp.tn('a'), 'one PG: nothing to choose');

-- ---------- changing ----------
select is(pg_temp.send('919700000701', pg_temp.pg('a'), 'rent due', pg_temp.pg('b'), 'rent due'),
  'known Bandra, known Bandra, known Powai, known Powai', 'a question sent right after a change is about the new PG');
select is((select string_agg(p.name, ', ' order by m.seq) from public.wa_messages m join public.properties p on p.id = m.property_id
  where m.wa_id = '919700000701' and m.body = 'rent due'), 'Bandra, Powai', 'a change leaves waiting questions where they were');
select is(pg_temp.send('919700000701', 'today'), 'known Powai', 'remembered');
select is(pg_temp.send('919700000701', pg_temp.at('menu:today', 'a'), 'today'), 'known Bandra, known Bandra',
  'an old button answers for its own PG, which becomes the current one');
select is(pg_temp.send('919700000701', pg_temp.at('room:20@4', 'b')), 'known Powai', 'the PG is the last part');

-- ---------- buttons that no longer count ----------
select is(pg_temp.send('919700000701', pg_temp.pg('z'), pg_temp.at('menu:today', 'z')), 'stale, stale', 'someone else''s PG');
select is(pg_temp.send('919700000701', 'pg:' || gen_random_uuid()), 'stale', 'a made-up PG');
select is((select count(*)::int from public.wa_messages where wa_id = '919700000701' and outcome ->> 'result' = 'stale' and body is not null), 0, 'and nothing of it is kept');
select is(pg_temp.send('919700000701', pg_temp.pg('c')), 'paused Worli', 'a PG that is switched off');
select is(pg_temp.send('919700000701', 'menu:today', 'pg:x'), 'known Powai, known Powai', 'neither changed the current PG');

-- ---------- the current PG goes away ----------
select pg_temp.on_off('b', false);
select is(pg_temp.send('919700000701', 'today'), 'known Bandra', 'one left: that one');
select pg_temp.on_off('b', true), pg_temp.on_off('c', true), pg_temp.on_off('a', false);
select is(pg_temp.send('919700000701', 'today'), 'choose', 'several left: they are asked');
select pg_temp.on_off('b', false), pg_temp.on_off('c', false);
select matches(pg_temp.send('919700000701', 'today'), '^paused ', 'none on: paused');
select pg_temp.on_off('a', true);

-- ---------- a removed warden ----------
select is(pg_temp.send('919700000702', pg_temp.at('menu:rent_due', 'a')), 'known Bandra', 'the warden''s button works');
select set_config('t.m2', pg_temp.newest('919700000702')::text, true);
delete from public.wa_pg_access where user_id = '00000000-0000-0000-0000-0000000000f2';
select is(public.wa_pgs(pg_temp.k(), pg_temp.tn('m2')), '[]'::jsonb, 'removed: no PGs, even for a message already waiting');
select is(pg_temp.send('919700000702', pg_temp.at('menu:rent_due', 'a'), pg_temp.pg('a')), 'unknown, unknown', 'and old buttons do nothing');

set local role anon;
select throws_ok($$ select public.wa_pgs('no', null) $$, '42501', 'Not allowed', 'needs the key');

select * from finish();
rollback;
