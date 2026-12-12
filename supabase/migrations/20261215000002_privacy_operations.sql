-- 1.19 Privacy operations, part 1: ID photo retention and the owner's data export.
-- Spec: docs/specs/2026-12-15-privacy-operations/spec.md

alter table public.property_settings
  add column id_retention_days integer not null default 180
    check (id_retention_days between 30 and 3650);
grant update (id_retention_days) on public.property_settings to authenticated;

alter table public.id_documents
  add column deleting_at timestamptz,
  add column deleted_at  timestamptz,
  add constraint id_documents_deleted_at check ((status = 'deleted') = (deleted_at is not null));

-- ---------------------------------------------------------------------------
-- Which ID files are due for deletion in a building (owner only; others get no rows).
--   replaced  : a newer photo replaced it
--   cancelled : the booking was cancelled
--   left      : move-out settled and the retention period after the leaving date has passed
-- ---------------------------------------------------------------------------
create or replace function public.id_deletion_due(p_property_id uuid)
returns table (doc_id uuid, tenancy_id uuid, tenant_name text, reason text, left_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, t.id, tn.full_name,
         case when d.status = 'replaced' then 'replaced'
              when t.status = 'cancelled' then 'cancelled'
              else 'left' end,
         case when d.status <> 'replaced' and t.status <> 'cancelled' then t.move_out_date end
  from public.id_documents d
  join public.tenancies t on t.org_id = d.org_id and t.id = d.tenancy_id
  join public.tenants tn on tn.org_id = t.org_id and tn.id = t.tenant_id
  join public.property_settings s on s.property_id = t.property_id
  where t.property_id = p_property_id
    and public.auth_is_owner(t.org_id)
    and d.status <> 'deleted'
    and (d.status = 'replaced'
         or t.status = 'cancelled'
         or (exists (select 1 from public.settlements x where x.tenancy_id = t.id)
             and t.move_out_date + s.id_retention_days < public.today_ist()))
  order by t.move_out_date nulls first, tn.full_name;
$$;

-- Step 1: stamp the due files (5-minute window for the Storage API calls) and return them.
create or replace function public.begin_id_deletion(p_property_id uuid)
returns setof public.id_documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  n integer;
begin
  select org_id into v_org from public.properties where id = p_property_id;
  if v_org is null then
    raise exception 'Building not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_org);
  return query
    update public.id_documents d set deleting_at = now()
    where d.id in (select x.doc_id from public.id_deletion_due(p_property_id) x)
    returning d.*;
  get diagnostics n = row_count;
  if n > 0 then
    perform public.write_audit(v_org, 'id.deletion_started', 'properties', p_property_id,
      jsonb_build_object('count', n));
  end if;
end;
$$;

-- Storage may remove (and, as its API needs, read) an ID file only while it is stamped, still
-- due, and only for the owner.
create or replace function public.id_delete_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.id_documents d
    join public.tenancies t on t.org_id = d.org_id and t.id = d.tenancy_id
    where d.storage_path = p_name
      and d.status <> 'deleted'
      and d.deleting_at > now() - interval '5 minutes'
      and public.auth_is_owner(d.org_id)
      and exists (select 1 from public.id_deletion_due(t.property_id) x where x.doc_id = d.id)
  );
$$;

create policy ids_delete_due on storage.objects for delete to authenticated
  using (bucket_id = 'ids' and public.id_delete_allowed(name));
create policy ids_select_due_for_delete on storage.objects for select to authenticated
  using (bucket_id = 'ids' and public.id_delete_allowed(name));

-- Step 2: mark as deleted only the documents whose file is really gone. Returns how many.
create or replace function public.finish_id_deletion(p_doc_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.id_documents;
  n integer := 0;
begin
  if coalesce(cardinality(p_doc_ids), 0) > 500 then
    raise exception 'Too many at once' using errcode = '22023';
  end if;
  for d in
    select * from public.id_documents
    where id = any (p_doc_ids) and status <> 'deleted' and deleting_at is not null
    for update
  loop
    perform public.require_owner(d.org_id);
    if not exists (select 1 from storage.objects o
                   where o.bucket_id = 'ids' and o.name = d.storage_path) then
      update public.id_documents
         set status = 'deleted', deleted_at = now(), deleting_at = null
       where id = d.id;
      perform public.write_audit(d.org_id, 'id.deleted', 'id_documents', d.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Data export: written to the audit log before the file is built.
-- ---------------------------------------------------------------------------
create or replace function public.log_export(p_property_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if p_kind is null or p_kind not in ('tenants', 'bills', 'payments') then
    raise exception 'Unknown export' using errcode = '22023';
  end if;
  select org_id into v_org from public.properties where id = p_property_id;
  if v_org is null then
    raise exception 'Building not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_org);
  perform public.write_audit(v_org, 'export.created', 'properties', p_property_id,
    jsonb_build_object('kind', p_kind));
end;
$$;

revoke all on function public.id_deletion_due(uuid) from public, anon;
revoke all on function public.begin_id_deletion(uuid) from public, anon;
revoke all on function public.id_delete_allowed(text) from public, anon;
revoke all on function public.finish_id_deletion(uuid[]) from public, anon;
revoke all on function public.log_export(uuid, text) from public, anon;
grant execute on function public.id_deletion_due(uuid) to authenticated;
grant execute on function public.begin_id_deletion(uuid) to authenticated;
grant execute on function public.id_delete_allowed(text) to authenticated;
grant execute on function public.finish_id_deletion(uuid[]) to authenticated;
grant execute on function public.log_export(uuid, text) to authenticated;
