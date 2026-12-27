-- Long lists: right figures after 1,000 bills.
-- Spec: docs/specs/2026-12-27-long-lists/spec.md
--
-- The API sends at most 1,000 rows of a list and doesn't say when there are more. These functions give one value
-- instead, so nothing can be cut off. They run with the caller's own access, and give null to anyone but the PG's
-- owner: a warden can read the payments they wrote down, so they would get a total of those.

-- What Rent and the owner's home show, and what decides which bills and late fees are due (packages/core does that).
-- "materialized": each list is read once, and the bills aren't worked out again for every condition on them.
create function public.rent_view(p_property_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_org   uuid := (select g.org_id from public.properties g where g.id = p_property_id);
  v_today date := public.today_ist();
  v_month date := date_trunc('month', v_today)::date;
begin
  if not public.auth_is_owner(v_org) then
    return null;
  end if;
  return (
    with bills as materialized (
      select b.id, b.tenancy_id, b.kind, b.period_from, b.due_date, b.total, b.outstanding
      from public.invoice_balances b where b.org_id = v_org and b.property_id = p_property_id
    ), owed as materialized (
      select b.tenancy_id, sum(b.total) as billed, sum(b.outstanding) as due,
        min(b.due_date) filter (where b.outstanding > 0) as oldest_due,
        sum(b.outstanding) filter (where b.due_date < v_today) as late,
        jsonb_agg(b.period_from order by b.period_from) filter (where b.kind = 'rent') as billed_from
      from bills b group by b.tenancy_id
    ), pays as materialized (
      select p.tenancy_id, p.amount, p.method, p.paid_on, p.status, p.recorded_role, p.recorded_by
      from public.payments p where p.org_id = v_org and p.property_id = p_property_id
    ), paid as materialized (
      select p.tenancy_id, sum(p.amount) as amount from pays p where p.status = 'confirmed' group by p.tenancy_id
    ), beds as materialized (
      select a.tenancy_id, jsonb_agg(jsonb_build_object('id', a.id, 'bed_id', a.bed_id, 'from', a.from_date, 'to', a.to_date) order by a.from_date) as list
      from public.bed_assignments a
      where a.org_id = v_org and a.property_id = p_property_id and a.status <> 'cancelled' group by a.tenancy_id
    ), people as materialized (
      select t.id, t.status, n.full_name as name, t.join_date, t.bill_from, t.move_out_date,
        -- The same as tenancy_balances, from the bills and payments already read.
        coalesce(o.due, 0) as due, greatest(coalesce(d.amount, 0) - coalesce(o.billed, 0), 0) as advance, o.oldest_due,
        coalesce(o.late, 0) as late,
        coalesce(o.billed_from, '[]') as billed_from, coalesce(b.list, '[]') as beds,
        (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'from', x.effective_from, 'rent', x.monthly_rent, 'add_ons', x.add_ons) order by x.effective_from), '[]')
         from public.tenancy_terms x where x.tenancy_id = t.id) as terms
      from public.tenancies t
      join public.tenants n on n.id = t.tenant_id
      left join owed o on o.tenancy_id = t.id
      left join paid d on d.tenancy_id = t.id
      left join beds b on b.tenancy_id = t.id
      where t.org_id = v_org and t.property_id = p_property_id and t.status <> 'cancelled'
    )
    select jsonb_build_object(
      -- Money taken from a deposit at move-out was collected when the deposit was paid.
      'collected', (select coalesce(sum(p.amount), 0) from pays p where p.status = 'confirmed' and p.method <> 'deposit'
                    and p.paid_on >= v_month and p.paid_on < v_month + interval '1 month'),
      'due', (select coalesce(sum(p.due), 0) from people p),
      'late', (select coalesce(sum(p.late), 0) from people p),
      'late_people', (select count(*) from people p where p.oldest_due < v_today),
      'waiting', (select count(*) from pays p where p.status = 'pending'),
      -- Cash each warden wrote down that the owner hasn't confirmed or rejected; handovers included.
      'cash', (
        select coalesce(jsonb_agg(jsonb_build_object('id', c.recorded_by, 'name', r.full_name, 'count', c.entries, 'amount', c.amount)), '[]')
        from (select p.recorded_by, count(*) as entries, sum(p.amount) as amount from pays p
              where p.status = 'pending' and p.method = 'cash' and p.recorded_role = 'warden' group by p.recorded_by) c
        left join public.profiles r on r.id = c.recorded_by),
      'people', (select coalesce(jsonb_agg(to_jsonb(p) - 'late' order by p.id), '[]') from people p),
      -- "fees": late fees already charged on the bill, cancelled ones too: those were waived.
      'late_bills', (
        select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'tenancy_id', b.tenancy_id, 'due_date', b.due_date, 'outstanding', b.outstanding,
          'fees', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = b.id and l.kind = 'late_fee')) order by b.due_date, b.id), '[]')
        from bills b join people p on p.id = b.tenancy_id
        where b.kind = 'rent' and b.outstanding > 0 and b.due_date < v_today),
      'rules', (
        select jsonb_build_object('billing_mode', s.billing_mode, 'due_day', s.due_day, 'late_fee_kind', s.late_fee_kind,
          'late_fee_amount', s.late_fee_amount, 'late_fee_grace_days', s.late_fee_grace_days, 'late_fee_cap', s.late_fee_cap)
        from public.property_settings s where s.property_id = p_property_id)));
end;
$$;

-- Every bill and what is paid on it, oldest first: the owner's download.
create function public.rent_bills(p_property_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_org uuid := (select g.org_id from public.properties g where g.id = p_property_id);
begin
  if not public.auth_is_owner(v_org) then
    return null;
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('tenancy_id', b.tenancy_id, 'kind', b.kind, 'period_from', b.period_from, 'period_to', b.period_to,
      'due_date', b.due_date, 'total', b.total, 'paid', b.paid_amount, 'outstanding', b.outstanding) order by b.due_date, b.id), '[]')
    from public.invoice_balances b where b.org_id = v_org and b.property_id = p_property_id);
end;
$$;

revoke all on function public.rent_view(uuid), public.rent_bills(uuid) from public, anon;
grant execute on function public.rent_view(uuid), public.rent_bills(uuid) to authenticated;

-- The morning check of WhatsApp's figures (20261226000016) had its own copy of the website's rules for money. Now it
-- reads what the pages read. The rest is as before.
create or replace function public.wa_web_figures(p_property_id uuid, p_owner uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_role   text := current_setting('role');
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_rent   jsonb;
  v        jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_owner, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', '', true), set_config('role', 'authenticated', true);
  v_rent := public.rent_view(p_property_id);
  select jsonb_build_object(
    -- Room by room, like the page ("offset 0" keeps it so): otherwise it checks the owner's access to every bed of every PG.
    'beds', (select count(*) from public.floors f
             cross join lateral (select r.id from public.rooms r where r.floor_id = f.id offset 0) r
             cross join lateral (select from public.beds x where x.room_id = r.id offset 0) x
             where f.property_id = p_property_id),
    'filled', b.filled, 'empty', b.empty, 'leaving', b.leaving,
    'collected', v_rent -> 'collected', 'payments', v_rent -> 'waiting', 'cash', h.cash, 'cash_count', h.cash_count,
    'owed', v_rent -> 'due', 'owing', o.owing, 'late', v_rent -> 'late_people', 'overdue', v_rent -> 'late',
    'complaints', c.open, 'old_complaints', c.old,
    'rates', (select count(*) from public.rate_decisions d join public.tenancies t on t.id = d.tenancy_id
              where d.property_id = p_property_id and d.status not in ('approved', 'flagged') and t.status <> 'cancelled'),
    'notices', (select count(*) from public.tenancies t
                where t.property_id = p_property_id and t.notice_request_on is not null and t.move_out_date is null),
    'residents', (select count(*) from public.tenancies t
                  where t.property_id = p_property_id and t.status = 'pending'
                    and exists (select 1 from public.id_documents d where d.tenancy_id = t.id and d.status = 'uploaded')))
    || o.each
  into v
  from (
    select count(*) filter (where s.status in ('occupied', 'on_notice')) as filled,
           count(*) filter (where s.status = 'vacant') as empty, count(*) filter (where s.status = 'on_notice') as leaving
    from public.bed_status s where s.property_id = p_property_id) b
  cross join (
    select coalesce(sum((w ->> 'amount')::bigint), 0) as cash, coalesce(sum((w ->> 'count')::bigint), 0) as cash_count
    from jsonb_array_elements(v_rent -> 'cash') w) h
  cross join (
    select count(*) as owing, coalesce(jsonb_object_agg('each:' || (p ->> 'id'), jsonb_build_array(p -> 'due', p -> 'oldest_due')), '{}') as each
    from jsonb_array_elements(v_rent -> 'people') p where (p ->> 'due')::bigint > 0) o
  cross join (
    select count(*) as open, count(*) filter (where x.created_at < now() - interval '48 hours') as old
    from public.complaints x where x.property_id = p_property_id and x.status <> 'fixed') c;
  perform set_config('role', v_role, true), set_config('request.jwt.claims', v_claims, true);
  return v;
end;
$$;
