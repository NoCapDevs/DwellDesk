-- Resident page behind sign-in (roadmap 1.16). Spec: docs/specs/2026-12-20-resident-page/spec.md

-- The signed-in person's stays, current first.
create or replace function public.my_stays()
returns table (tenancy_id uuid, pg_name text, room text, bed text, join_date date, move_out_date date, current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, p.name, r.name, b.label, t.join_date, t.move_out_date,
         (t.move_out_date is null or t.move_out_date >= public.today_ist()) as current
  from public.tenants x
  join public.tenancies t on t.tenant_id = x.id and t.org_id = x.org_id
  join public.properties p on p.id = t.property_id
  left join lateral (
    select a.bed_id from public.bed_assignments a
    where a.tenancy_id = t.id and a.status <> 'cancelled'
    order by a.from_date desc limit 1
  ) a on true
  left join public.beds b on b.id = a.bed_id
  left join public.rooms r on r.id = b.room_id
  where x.user_id = auth.uid() and auth.uid() is not null and t.status = 'active'
  order by (t.move_out_date is null or t.move_out_date >= public.today_ist()) desc, t.join_date desc;
$$;

-- The personal-link token for one of the caller's own stays (made if missing).
create or replace function public.my_stay_token(p_tenancy_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies;
  v_link public.tenant_links;
  v_version integer;
  v_token text;
begin
  select t.* into v from public.tenancies t join public.tenants x on x.id = t.tenant_id
  where t.id = p_tenancy_id and t.status = 'active' and x.user_id = auth.uid() and auth.uid() is not null;
  if v.id is null then
    raise exception 'Stay not found' using errcode = 'P0002';
  end if;
  insert into public.org_secrets (org_id) values (v.org_id) on conflict do nothing;
  select * into v_link from public.tenant_links where tenancy_id = v.id and revoked_at is null;
  if v_link.id is not null then
    return public.link_token_for(v.org_id, v.id, v_link.version);
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.tenant_links where tenancy_id = v.id;
  v_token := public.link_token_for(v.org_id, v.id, v_version);
  insert into public.tenant_links (org_id, tenancy_id, version, token_hash, created_by)
  values (v.org_id, v.id, v_version, extensions.digest(v_token, 'sha256'), auth.uid());
  perform public.write_audit(v.org_id, 'tenant_link.created', 'tenancies', v.id);
  return v_token;
end;
$$;

revoke execute on function public.my_stays() from public, anon;
revoke execute on function public.my_stay_token(uuid) from public, anon;
grant execute on function public.my_stays() to authenticated;
grant execute on function public.my_stay_token(uuid) to authenticated;
