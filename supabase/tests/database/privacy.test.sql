-- Privacy operations part 1 (1.19): ID retention and export audit.
-- Spec: docs/specs/2026-12-15-privacy-operations/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(27);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner.a@p.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f2', 'owner.b@p.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f3', 'warden@p.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f4', 'riya@p.test',    now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f5', 'meera@p.test',   now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
$$;
create function pg_temp.bed(p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = '101' and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;
-- Upload a file into an issued slot (as the signed-in tenant would).
create function pg_temp.upload(p_slot jsonb) returns uuid language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name) values ('ids', p_slot ->> 'path');
  perform public.mark_join_id_uploaded((p_slot ->> 'doc_id')::uuid);
  return (p_slot ->> 'doc_id')::uuid;
end;
$$;
create function pg_temp.files() returns int language sql as $$
  select count(*)::int from storage.objects
  where bucket_id = 'ids' and name like 'org/' || current_setting('t.org') || '/%';
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
set local role postgres;
update public.property_settings set billing_mode = 'calendar' where property_id = current_setting('t.p1')::uuid;
update public.properties set live_at = now() where id = current_setting('t.p1')::uuid;
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000f3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000f3';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select public.create_organization('Lotus Hostel');
set local role postgres;

-- Tenant 1 (bed A): first photo never confirmed and replaced; moves out today and is settled.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select set_config('t.tok1', public.create_bed_link(pg_temp.bed('A'), public.today_ist(), 900000, 0), true);
select set_config('t.tok2', public.create_bed_link(pg_temp.bed('B'), public.today_ist(), 900000, 0), true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f4');
select set_config('t.slot1', public.join_bed(current_setting('t.tok1'), 'Riya Sen', '+919800000801', '', '', 'Sunita', 'Mother',
  '+919700000801', 'aadhaar', '2026-12-14', true)::text, true);
insert into storage.objects (bucket_id, name) values ('ids', current_setting('t.slot1')::jsonb ->> 'path');
select set_config('t.old', current_setting('t.slot1')::jsonb ->> 'doc_id', true);
select set_config('t.t1', current_setting('t.slot1')::jsonb ->> 'tenancy_id', true);
select set_config('t.cur', pg_temp.upload(public.resend_join_id(current_setting('t.tok1'), 'passport'))::text, true);
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.set_move_out(current_setting('t.t1')::uuid, public.today_ist());
select public.settle_move_out(current_setting('t.t1')::uuid, '[]', 'none');
set local role postgres;
-- Tenant 2 (bed B): the stay is cancelled.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f5');
select set_config('t.slot2', public.join_bed(current_setting('t.tok2'), 'Meera Nair', '+919800000802', '', '', 'Ravi', 'Father',
  '+919700000802', 'pan', '2026-12-14', true)::text, true);
select set_config('t.can', pg_temp.upload(current_setting('t.slot2')::jsonb)::text, true);
set local role postgres;
update public.bed_assignments set status = 'cancelled' where tenancy_id = (current_setting('t.slot2')::jsonb ->> 'tenancy_id')::uuid;
update public.tenancies set status = 'cancelled' where id = (current_setting('t.slot2')::jsonb ->> 'tenancy_id')::uuid;

-- ---------- what is due ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select results_eq(
  format($$ select doc_id::text, reason from public.id_deletion_due(%L) order by reason $$, current_setting('t.p1')),
  format($$ values (%L, 'cancelled'), (%L, 'replaced') $$, current_setting('t.can'), current_setting('t.old')),
  'due: a cancelled booking''s ID and a replaced photo; not a tenant who left today');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select is((select count(*)::int from public.id_deletion_due(current_setting('t.p1')::uuid)), 0, 'a warden sees nothing due');
select throws_ok(format($$ select public.begin_id_deletion(%L) $$, current_setting('t.p1')), '42501', null, 'a warden cannot delete IDs');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select is((select count(*)::int from public.id_deletion_due(current_setting('t.p1')::uuid)), 0, 'another org sees nothing');
set local role postgres;
select pg_temp.as_anon();
select throws_ok(format($$ select * from public.id_deletion_due(%L) $$, current_setting('t.p1')), '42501', null, 'a visitor cannot ask');
set local role postgres;

-- ---------- storage only while stamped ----------
select set_config('storage.allow_delete_query', 'true', true);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
delete from storage.objects where bucket_id = 'ids';
set local role postgres;
select is(pg_temp.files(), 3, 'the owner cannot remove ID files that are not stamped');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from public.begin_id_deletion(current_setting('t.p1')::uuid)), 2, 'starting a deletion stamps the 2 due files');
select is((select count(*)::int from public.id_documents d where public.id_delete_allowed(d.storage_path)
             is distinct from exists (select 1 from public.id_deletion_due(current_setting('t.p1')::uuid) x where x.doc_id = d.id)), 0,
  'the rule on the files says the same as the list, for every ID');
delete from storage.objects where bucket_id = 'ids';
set local role postgres;
select is(pg_temp.files(), 1, 'then only those 2 files can be removed; the current tenant''s stays');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select is(public.finish_id_deletion(array[current_setting('t.old'), current_setting('t.can'), current_setting('t.cur')]::uuid[]), 2,
  'finishing marks only the removed files as deleted');
select is(public.finish_id_deletion(array[current_setting('t.old')]::uuid[]), 0, 'finishing twice changes nothing');
select throws_ok(format($$ select public.log_id_view(%L) $$, current_setting('t.old')), '22023', 'No file to show', 'a deleted ID cannot be opened');
select is((select count(*)::int from public.id_deletion_due(current_setting('t.p1')::uuid)), 0, 'nothing is due after');
set local role postgres;
select results_eq(
  format($$ select status::text, deleted_at is not null from public.id_documents where id in (%L, %L, %L) order by status::text $$,
         current_setting('t.old'), current_setting('t.can'), current_setting('t.cur')),
  $$ values ('accepted', false), ('deleted', true), ('deleted', true) $$,
  'statuses after deleting');
select is((select count(*)::int from public.audit_log where org_id = current_setting('t.org')::uuid and action = 'id.deleted'), 2,
  'each deletion is in the audit log');
select is((select count(*)::int from public.audit_log where org_id = current_setting('t.org')::uuid and action = 'id.deletion_started'), 1,
  'and the start of it');

-- ---------- the retention period ----------
select throws_ok(format($$ update public.property_settings set id_retention_days = 10 where property_id = %L $$, current_setting('t.p1')),
  '23514', null, 'retention is at least 30 days');
update public.tenancies set join_date = public.today_ist() - 90, move_out_date = public.today_ist() - 31
where id = current_setting('t.t1')::uuid;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from public.id_deletion_due(current_setting('t.p1')::uuid)), 0, 'left 31 days ago: kept for 180 days');
update public.property_settings set id_retention_days = 30 where property_id = current_setting('t.p1')::uuid;
select results_eq(
  format($$ select doc_id::text, reason, left_on from public.id_deletion_due(%L) $$, current_setting('t.p1')),
  format($$ values (%L, 'left', public.today_ist() - 31) $$, current_setting('t.cur')),
  'with 30 days set by the owner, it is due');

select is((select count(*)::int from public.begin_id_deletion(current_setting('t.p1')::uuid)), 1, 'stamped');
select is(public.finish_id_deletion(array[current_setting('t.cur')]::uuid[]), 0, 'not marked deleted while the file is still there');
update public.property_settings set id_retention_days = 180 where property_id = current_setting('t.p1')::uuid;
select is((select count(*)::int from public.id_documents where public.id_delete_allowed(storage_path)), 0,
  'nor removed once the owner sets more days, though the deletion was started');
update public.property_settings set id_retention_days = 30 where property_id = current_setting('t.p1')::uuid;
set local role postgres;
update public.id_documents set deleting_at = now() - interval '6 minutes' where id = current_setting('t.cur')::uuid;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
delete from storage.objects where bucket_id = 'ids';
set local role postgres;
select is(pg_temp.files(), 1, 'after 5 minutes the stamp no longer lets the file be removed');

-- ---------- export audit ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select lives_ok(format($$ select public.log_export(%L, 'tenants') $$, current_setting('t.p1')), 'the owner exports');
select throws_ok(format($$ select public.log_export(%L, 'ids') $$, current_setting('t.p1')), '22023', 'Unknown export', 'only known exports');
set local role postgres;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select throws_ok(format($$ select public.log_export(%L, 'payments') $$, current_setting('t.p1')), '42501', null, 'a warden cannot export');
set local role postgres;
select is((select details ->> 'kind' from public.audit_log where org_id = current_setting('t.org')::uuid and action = 'export.created'), 'tenants',
  'the export is in the audit log');

select * from finish();
rollback;
