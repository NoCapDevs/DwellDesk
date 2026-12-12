-- Import existing tenants (roadmap 1.6). Spec: docs/specs/2026-12-13-import-tenants/spec.md
-- All rows or none. Each row: tenant + tenancy + bed + first rent term (via add_tenant),
-- billing from the next period, an opening bill for dues and the deposit already held.

create or replace function public.import_tenants(p_property_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  r jsonb;
  v_count integer := 0;
  v_bed uuid;
  v_tenancy uuid;
  v_invoice uuid;
  v_join date;
  v_bill_from date;
  v_dues bigint;
  v_deposit bigint;
begin
  select org_id into v_org from public.properties where id = p_property_id;
  if v_org is null then
    raise exception 'Building not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_org);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Nothing to import' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 300 then
    raise exception 'Import at most 300 tenants at a time' using errcode = '22023';
  end if;
  if not exists (select 1 from public.property_settings where property_id = p_property_id and billing_mode is not null) then
    raise exception 'Choose how rent months work in Building settings first' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      v_join := (r ->> 'join_date')::date;
      v_bill_from := (r ->> 'bill_from')::date;
      v_dues := coalesce((r ->> 'dues')::bigint, 0);
      v_deposit := coalesce((r ->> 'deposit')::bigint, 0);

      select b.id into v_bed
      from public.beds b join public.rooms rm on rm.id = b.room_id
      where b.property_id = p_property_id
        and lower(rm.name) = lower(btrim(r ->> 'room'))
        and upper(b.label) = upper(btrim(r ->> 'bed'));
      if v_bed is null then
        raise exception 'Room % has no bed %', r ->> 'room', r ->> 'bed' using errcode = '22023';
      end if;
      if v_join is null or v_join > public.today_ist() then
        raise exception 'the joining date can''t be in the future' using errcode = '22023';
      end if;
      if v_bill_from is null or v_bill_from <= public.today_ist() or v_bill_from > public.today_ist() + 32 then
        raise exception 'the first bill date is not valid' using errcode = '22023';
      end if;
      if v_dues < 0 or v_dues % 100 <> 0 or v_deposit < 0 or v_deposit % 100 <> 0 then
        raise exception 'amounts must be whole rupees' using errcode = '22023';
      end if;

      v_tenancy := public.add_tenant(v_bed, r ->> 'name', r ->> 'phone', null, v_join, (r ->> 'rent')::bigint);
      update public.tenancies set bill_from = v_bill_from where id = v_tenancy;

      if v_dues > 0 then
        insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
        values (v_org, p_property_id, v_tenancy, 'opening', public.today_ist(), auth.uid())
        returning id into v_invoice;
        insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
        values (v_org, v_invoice, v_tenancy, 'opening', 'Earlier dues', v_dues, auth.uid());
      end if;
      if v_deposit > 0 then
        insert into public.deposit_ledger (org_id, property_id, tenancy_id, kind, amount, note, on_date, created_by)
        values (v_org, p_property_id, v_tenancy, 'received', v_deposit, 'Held before DwellDesk', v_join, auth.uid());
      end if;

      perform public.write_audit(v_org, 'tenancy.imported', 'tenancies', v_tenancy);
      v_count := v_count + 1;
    exception when others then
      raise exception 'Row %: %', coalesce(r ->> 'line', (v_count + 1)::text), sqlerrm using errcode = sqlstate;
    end;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.import_tenants(uuid, jsonb) from public, anon;
grant execute on function public.import_tenants(uuid, jsonb) to authenticated;
