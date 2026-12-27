-- Old ID photos: which ones are due for deletion is written once.
-- Spec: docs/specs/2026-12-27-small-repairs/spec.md
--
-- The owner's list knew about people who were turned down in the residents' week. The rule that lets the owner delete
-- a file looked for the person's stay, and they never had one, so their photo stayed for good. The rule also went
-- through the PG's whole list for every single file. Now both read this view. What is due doesn't change, and both
-- functions keep their answer and their rights.

create view public.id_documents_due with (security_invoker = true) as
  select d.id as doc_id, d.org_id, t.property_id, t.id as tenancy_id, n.full_name as tenant_name,
    case when d.status = 'replaced' then 'replaced' when t.status = 'cancelled' then 'cancelled' else 'left' end as reason,
    case when d.status <> 'replaced' and t.status <> 'cancelled' then t.move_out_date end as left_on,
    d.storage_path, d.deleting_at
  from public.id_documents d
  join public.tenancies t on t.org_id = d.org_id and t.id = d.tenancy_id
  join public.tenants n on n.org_id = t.org_id and n.id = t.tenant_id
  join public.property_settings s on s.property_id = t.property_id
  where d.status <> 'deleted'
    and (d.status = 'replaced'
         or t.status = 'cancelled'
         or (exists (select 1 from public.settlements x where x.tenancy_id = t.id)
             and t.move_out_date + s.id_retention_days < public.today_ist()))
  union all
  -- From the residents' week, without a stay: turned down, or sent again.
  select d.id, d.org_id, c.property_id, null, c.full_name, 'cancelled', null, d.storage_path, d.deleting_at
  from public.id_documents d
  join public.resident_claims c on c.org_id = d.org_id and c.id = d.claim_id
  where d.tenancy_id is null and d.status <> 'deleted' and (c.status = 'rejected' or d.status = 'replaced');
-- Only the two functions below read it.
revoke all on public.id_documents_due from anon, authenticated;

-- What the owner sees listed, and what begin_id_deletion stamps.
create or replace function public.id_deletion_due(p_property_id uuid)
returns table (doc_id uuid, tenancy_id uuid, tenant_name text, reason text, left_on date)
language sql stable security definer set search_path = '' as $$
  select x.doc_id, x.tenancy_id, x.tenant_name, x.reason, x.left_on
  from public.id_documents_due x
  where x.property_id = (select p.id from public.properties p where p.id = p_property_id and public.auth_is_owner(p.org_id))
  order by x.left_on nulls first, x.tenant_name;
$$;

-- Storage asks this for each file: the owner may remove it only in the 5 minutes after begin_id_deletion.
create or replace function public.id_delete_allowed(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.id_documents_due x
    where x.storage_path = p_name and x.deleting_at > now() - interval '5 minutes' and public.auth_is_owner(x.org_id));
$$;
