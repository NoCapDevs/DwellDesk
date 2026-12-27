-- Rent paid at the desk, part 2: screenshots' storage, the figures, what each person sees, WhatsApp.
-- Spec: docs/specs/2026-12-27-rent-proof/spec.md

-- 1. Screenshots: private, a file only on a path just issued, seen only by the owner after a log entry ------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create function public.proof_upload_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rent_proofs p
    where p.storage_path = p_name and p.status = 'awaiting_file' and p.created_at > now() - interval '30 minutes');
$$;

create function public.proof_view_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rent_proofs p
    where p.storage_path = p_name and public.auth_is_owner(p.org_id) and exists (
      select 1 from public.audit_log a
      where a.org_id = p.org_id and a.action = 'rent_proof.viewed' and a.entity_id = p.id
        and a.actor_id = auth.uid() and a.created_at > now() - interval '5 minutes'));
$$;

-- The paths of one payment's screenshots, each view written down first.
create function public.log_proof_view(p_request_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rent_requests;
  p public.rent_proofs;
  v_out text[] := '{}';
begin
  select * into r from public.rent_requests where id = p_request_id;
  if r.id is null then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(r.org_id);
  for p in select * from public.rent_proofs x where x.request_id = r.id and x.status = 'uploaded' order by x.uploaded_at, x.id loop
    perform public.write_audit(p.org_id, 'rent_proof.viewed', 'rent_proofs', p.id);
    v_out := v_out || p.storage_path;
  end loop;
  return v_out;
end;
$$;

-- Deleted with the ID photo: the same date, the same button.
create view public.rent_proofs_due with (security_invoker = true) as
select p.id as proof_id, p.org_id, t.property_id, t.id as tenancy_id, n.full_name as tenant_name,
  case when t.status = 'cancelled' then 'cancelled' else 'left' end as reason,
  case when t.status <> 'cancelled' then t.move_out_date end as left_on, p.storage_path, p.deleting_at
from public.rent_proofs p
join public.tenancies t on t.org_id = p.org_id and t.id = p.tenancy_id
join public.tenants n on n.org_id = t.org_id and n.id = t.tenant_id
join public.property_settings s on s.property_id = t.property_id
where p.status <> 'deleted' and (t.status = 'cancelled'
  or (exists (select 1 from public.settlements x where x.tenancy_id = t.id)
      and t.move_out_date + s.id_retention_days < public.today_ist()));
revoke all on public.rent_proofs_due from public, anon, authenticated;
grant select on public.rent_proofs_due to authenticated;

create function public.proof_delete_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rent_proofs_due x
    where x.storage_path = p_name and x.deleting_at > now() - interval '5 minutes' and public.auth_is_owner(x.org_id));
$$;

create function public.begin_proof_deletion(p_property_id uuid)
returns table (proof_id uuid, storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  n integer;
begin
  select g.org_id into v_org from public.properties g where g.id = p_property_id;
  if v_org is null then
    raise exception 'Building not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_org);
  return query
    update public.rent_proofs p set deleting_at = now()
    where p.id in (select x.proof_id from public.rent_proofs_due x where x.property_id = p_property_id limit 500)
    returning p.id, p.storage_path;
  get diagnostics n = row_count;
  if n > 0 then
    perform public.write_audit(v_org, 'rent_proof.deletion_started', 'properties', p_property_id, jsonb_build_object('count', n));
  end if;
end;
$$;

create function public.finish_proof_deletion(p_proof_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.rent_proofs;
  n integer := 0;
begin
  if coalesce(cardinality(p_proof_ids), 0) > 500 then
    raise exception 'Too many at once' using errcode = '22023';
  end if;
  for p in
    select * from public.rent_proofs where id = any (p_proof_ids) and status <> 'deleted' and deleting_at is not null for update
  loop
    perform public.require_owner(p.org_id);
    if not exists (select 1 from storage.objects o where o.bucket_id = 'proofs' and o.name = p.storage_path) then
      update public.rent_proofs set status = 'deleted', deleted_at = now(), deleting_at = null where id = p.id;
      perform public.write_audit(p.org_id, 'rent_proof.deleted', 'rent_proofs', p.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

create policy proofs_insert_issued_slot on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'proofs' and public.proof_upload_allowed(name));
create policy proofs_select_owner_after_log on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and public.proof_view_allowed(name));
create policy proofs_select_due_for_delete on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and public.proof_delete_allowed(name));
create policy proofs_delete_due on storage.objects for delete to authenticated
  using (bucket_id = 'proofs' and public.proof_delete_allowed(name));

revoke all on function public.proof_upload_allowed(text), public.proof_view_allowed(text), public.log_proof_view(uuid),
  public.proof_delete_allowed(text), public.begin_proof_deletion(uuid), public.finish_proof_deletion(uuid[])
  from public, anon, authenticated;
grant execute on function public.proof_upload_allowed(text) to anon, authenticated;
grant execute on function public.proof_view_allowed(text), public.log_proof_view(uuid), public.proof_delete_allowed(text),
  public.begin_proof_deletion(uuid), public.finish_proof_deletion(uuid[]) to authenticated;

-- 2. Late fees stop on the day everything was sent, and a removed one stays removed ---------------------------------

create or replace function public.add_late_fee(p_invoice_id uuid, p_amount bigint, p_as_of date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_id uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice_id;
  if v_inv.id is null then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_inv.org_id);
  perform public.assert_whole_rupees(p_amount, 'the late fee');
  if p_as_of is null or p_as_of <= v_inv.due_date then
    raise exception 'A late fee starts after the due date' using errcode = '22023';
  end if;
  perform public.lock_bill(v_inv.id);
  if exists (select 1 from public.rent_requests r where r.invoice_id = v_inv.id and r.status = 'open'
               and (r.sent_at at time zone 'Asia/Kolkata')::date < p_as_of)
     or exists (select 1 from public.invoice_lines c join public.invoice_lines f on f.id = c.cancels_line_id
                where f.invoice_id = v_inv.id and f.kind = 'late_fee') then
    return null;
  end if;
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, created_by)
  values (v_inv.org_id, v_inv.id, v_inv.tenancy_id, 'late_fee', 'Late fee', p_as_of, p_as_of, p_amount, auth.uid())
  on conflict (invoice_id, to_date) where kind = 'late_fee' do nothing
  returning id into v_id;
  if v_id is not null then
    perform public.write_audit(v_inv.org_id, 'invoice.late_fee_added', 'invoice_lines', v_id);
  end if;
  return v_id;
end;
$$;

-- 3. The figures ----------------------------------------------------------------------------------------------------

-- One month's bills, deposits apart: billed = collected + waiting + not paid. The web and WhatsApp use this.
create function public.rent_month(p_property_id uuid, p_month date)
returns table (billed bigint, collected bigint, waiting bigint, due bigint, people bigint, online bigint, cash bigint)
language sql
stable
set search_path = ''
as $$
  with b as materialized (
    select s.invoice_id, s.tenancy_id, s.total, s.paid, s.waiting, s.due from public.bill_status s
    where s.property_id = p_property_id and s.kind <> 'deposit' and s.total > 0
      and s.month = date_trunc('month', p_month::timestamp)::date
  )
  select coalesce(sum(b.total), 0)::bigint, coalesce(sum(b.paid), 0)::bigint, coalesce(sum(b.waiting), 0)::bigint,
    coalesce(sum(b.due), 0)::bigint, count(distinct b.tenancy_id),
    coalesce((select sum(p.amount) from public.payments p where p.invoice_id in (select x.invoice_id from b x)
      and p.status = 'confirmed' and p.method = 'upi'), 0)::bigint,
    coalesce((select sum(p.amount) from public.payments p where p.invoice_id in (select x.invoice_id from b x)
      and p.status = 'confirmed' and p.method = 'cash'), 0)::bigint
  from b;
$$;

-- Cash wardens have taken that the owner hasn't approved: on a bill, or an entry from before.
create view public.warden_cash with (security_invoker = true) as
select r.org_id, r.property_id, r.tenancy_id, r.cash_by as warden_id, r.cash_amount as amount,
  (r.cash_at at time zone 'Asia/Kolkata')::date as on_date, r.cash_at as at, r.id
from public.rent_requests r where r.status = 'open' and r.cash_amount is not null
union all
select p.org_id, p.property_id, p.tenancy_id, p.recorded_by, p.amount, p.paid_on, p.created_at, p.id
from public.payments p where p.status = 'pending' and p.method = 'cash' and p.recorded_role = 'warden';
revoke all on public.warden_cash from public, anon, authenticated;
grant select on public.warden_cash to authenticated;

-- Payments the owner can act on now, entries from before included.
create function public.payments_to_check(p_property_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select (select count(*) from public.bill_status s where s.property_id = p_property_id and s.owner_turn)
       + (select count(*) from public.payments p where p.property_id = p_property_id and p.status = 'pending');
$$;

-- What each resident still has to pay. What they sent, and waits for the owner, isn't asked for again.
create or replace function public.rent_owed(p_property_id uuid)
returns table (tenancy_id uuid, name text, room text, bed text, due bigint, oldest_due date, overdue bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with owed as (
    select s.tenancy_id, sum(s.due)::bigint as due, min(s.due_date) filter (where s.due > 0) as oldest_due,
           coalesce(sum(s.due) filter (where s.due_date < public.today_ist()), 0)::bigint as overdue
    from public.bill_status s where s.property_id = p_property_id group by s.tenancy_id
  ), places as materialized (
    -- Someone changing rooms: where they are now.
    select distinct on (p.tenancy_id) p.tenancy_id, p.room, p.bed
    from public.bed_people p where p.property_id = p_property_id
    order by p.tenancy_id, p.joining_on nulls first
  )
  select o.tenancy_id, n.full_name, b.room, b.bed, o.due, o.oldest_due, o.overdue
  from owed o
  join public.tenancies t on t.id = o.tenancy_id and t.status <> 'cancelled'
  join public.tenants n on n.id = t.tenant_id
  left join places b on b.tenancy_id = o.tenancy_id
  where o.due > 0
  order by o.due desc, b.room, n.full_name;
$$;

create or replace function public.rent_view(p_property_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org   uuid := (select g.org_id from public.properties g where g.id = p_property_id);
  v_today date := public.today_ist();
begin
  if not public.auth_is_owner(v_org) then
    return null;
  end if;
  return (
    with bills as materialized (
      select b.invoice_id as id, b.tenancy_id, b.kind, b.period_from, b.due_date, b.total, b.left_to_pay, b.due, b.waiting, b.sent_at
      from public.bill_status b where b.org_id = v_org and b.property_id = p_property_id
    ), owed as materialized (
      select b.tenancy_id, sum(b.total) as billed, sum(b.due) as due, sum(b.waiting) as waiting,
        min(b.due_date) filter (where b.due > 0) as oldest_due,
        sum(b.due) filter (where b.due_date < v_today) as late,
        jsonb_agg(b.period_from order by b.period_from) filter (where b.kind = 'rent') as billed_from
      from bills b group by b.tenancy_id
    ), paid as materialized (
      select p.tenancy_id, sum(p.amount) as amount from public.payments p
      where p.org_id = v_org and p.property_id = p_property_id and p.status = 'confirmed' group by p.tenancy_id
    ), beds as materialized (
      select a.tenancy_id, jsonb_agg(jsonb_build_object('id', a.id, 'bed_id', a.bed_id, 'from', a.from_date, 'to', a.to_date) order by a.from_date) as list
      from public.bed_assignments a
      where a.org_id = v_org and a.property_id = p_property_id and a.status <> 'cancelled' group by a.tenancy_id
    ), people as materialized (
      select t.id, t.status, n.full_name as name, t.join_date, t.bill_from, t.move_out_date,
        coalesce(o.due, 0) as due, coalesce(o.waiting, 0) as waiting,
        greatest(coalesce(d.amount, 0) - coalesce(o.billed, 0), 0) as advance, o.oldest_due,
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
      'collected', (select m.collected from public.rent_month(p_property_id, v_today) m),
      -- Still to pay; what waits for the owner is not in it.
      'due', (select coalesce(sum(p.due), 0) from people p),
      'late', (select coalesce(sum(p.late), 0) from people p),
      'late_people', (select count(*) from people p where p.oldest_due < v_today),
      'waiting', public.payments_to_check(p_property_id),
      'cash', (
        select coalesce(jsonb_agg(jsonb_build_object('id', c.warden_id, 'name', r.full_name, 'count', c.entries, 'amount', c.amount)), '[]')
        from (select w.warden_id, count(*) as entries, sum(w.amount) as amount from public.warden_cash w
              where w.property_id = p_property_id group by w.warden_id) c
        left join public.profiles r on r.id = c.warden_id),
      'people', (select coalesce(jsonb_agg(to_jsonb(p) - 'late' order by p.id), '[]') from people p),
      -- "fees": late fees on the bill so far. "sent_on": everything was sent that day, so fees stop there.
      -- A bill whose late fee was removed gets no more of them.
      'late_bills', (
        select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'tenancy_id', b.tenancy_id, 'due_date', b.due_date, 'outstanding', b.left_to_pay,
          'sent_on', (b.sent_at at time zone 'Asia/Kolkata')::date,
          'fees', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = b.id and l.kind = 'late_fee')) order by b.due_date, b.id), '[]')
        from bills b join people p on p.id = b.tenancy_id
        where b.kind = 'rent' and b.left_to_pay > 0 and b.due_date < v_today
          and not exists (select 1 from public.invoice_lines c join public.invoice_lines f on f.id = c.cancels_line_id
                          where f.invoice_id = b.id and f.kind = 'late_fee')),
      'rules', (
        select jsonb_build_object('billing_mode', s.billing_mode, 'due_day', s.due_day, 'late_fee_kind', s.late_fee_kind,
          'late_fee_amount', s.late_fee_amount, 'late_fee_grace_days', s.late_fee_grace_days, 'late_fee_cap', s.late_fee_cap)
        from public.property_settings s where s.property_id = p_property_id)));
end;
$$;

-- 4. What each person sees ---------------------------------------------------------------------------------------------

create function public.bill_name(p_kind public.invoice_kind, p_period_from date, p_due date)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('kind', p_kind, 'period_from', p_period_from, 'due_date', p_due);
$$;

create function public.first_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select split_part(btrim(p.full_name), ' ', 1) from public.profiles p where p.id = p_user;
$$;

-- What was sent for one bill, as the owner checks it.
create function public.request_json(s public.bill_status)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.request_id is null or s.state in ('paid', 'part_paid', 'not_paid') then null else jsonb_build_object(
    'id', s.request_id, 'version', s.version, 'sent_at', s.sent_at,
    'cash', s.cash, 'cash_by', public.first_name(s.cash_by), 'cash_at', s.cash_at, 'cash_confirmed', s.cash_confirmed_at is not null,
    'claimed', s.claimed_at is not null, 'claimed_at', s.claimed_at, 'disputed', s.disputed_at is not null,
    'screenshots', s.screenshots, 'rest', s.rest, 'asked', s.asked_at is not null, 'asked_reason', s.asked_reason,
    'flag', case when s.flagged_at is not null then jsonb_build_object('reason', s.flag_reason, 'note', s.flag_note, 'at', s.flagged_at,
      'reply', case when s.replied_at is not null then jsonb_build_object('note', s.reply_note, 'closed', s.reply_closed,
        'by', public.first_name(s.replied_by), 'at', s.replied_at) end) end,
    'owner_turn', s.owner_turn) end;
$$;

-- The owner's money page and home: the month, the last six, what was sent, and how each resident's bill stands.
create function public.rent_desk(p_property_id uuid, p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', coalesce(p_month, public.today_ist())::timestamp)::date;
  v_this  date := date_trunc('month', public.today_ist()::timestamp)::date;
begin
  if not public.auth_is_owner((select g.org_id from public.properties g where g.id = p_property_id)) then
    return null;
  end if;
  return (
    with bills as materialized (select s as rec, s.* from public.bill_status s where s.property_id = p_property_id),
    latest as (
      -- The oldest bill with something left, else the newest.
      select distinct on (b.tenancy_id) b.tenancy_id, b.invoice_id, b.state, b.total, b.paid, b.waiting, b.due, b.kind, b.period_from, b.due_date
      from bills b where b.total > 0
      order by b.tenancy_id, (b.left_to_pay = 0 and b.request_id is null), case when b.left_to_pay > 0 or b.request_id is not null then b.due_date end, b.due_date desc, b.created_at
    )
    select jsonb_build_object(
      'has_warden', public.pg_has_warden(p_property_id),
      'month', (select to_jsonb(m) || jsonb_build_object('from', v_month) from public.rent_month(p_property_id, v_month) m),
      'months', (
        -- By the same rule as rent_month, from the bills already read.
        select coalesce(jsonb_agg(jsonb_build_object('from', x.month, 'billed', x.billed, 'collected', x.collected, 'waiting', x.waiting, 'due', x.due)
          order by x.month desc), '[]')
        from (select b.month, sum(b.total) as billed, sum(b.paid) as collected, sum(b.waiting) as waiting, sum(b.due) as due
              from bills b where b.kind <> 'deposit' and b.total > 0 and b.month >= (v_this - interval '5 months')::date
              group by b.month) x),
      'requests', (
        select coalesce(jsonb_agg(public.request_json(b.rec) || jsonb_build_object('invoice_id', b.invoice_id, 'tenancy_id', b.tenancy_id,
            'bill', public.bill_name(b.kind, b.period_from, b.due_date), 'total', b.total, 'paid', b.paid, 'left', b.left_to_pay, 'state', b.state)
          order by coalesce(b.sent_at, b.cash_at), b.invoice_id), '[]')
        from bills b where public.request_json(b.rec) is not null),
      'residents', (
        select coalesce(jsonb_agg(jsonb_build_object('tenancy_id', l.tenancy_id, 'invoice_id', l.invoice_id, 'state', l.state, 'total', l.total,
          'paid', l.paid, 'waiting', l.waiting, 'due', l.due, 'bill', public.bill_name(l.kind, l.period_from, l.due_date))), '[]') from latest l)));
end;
$$;

-- One bill with everything that happened to it: the owner only.
create function public.owner_bill(p_invoice_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b public.bill_status := public.bill_now(p_invoice_id);
begin
  if b.invoice_id is null or not public.auth_is_owner(b.org_id) then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'invoice_id', b.invoice_id, 'tenancy_id', b.tenancy_id, 'property_id', b.property_id, 'name', n.full_name, 'phone', n.phone,
      'floor', a.floor, 'room', a.room, 'bed', a.bed,
      'bill', public.bill_name(b.kind, b.period_from, b.due_date), 'period_to', b.period_to,
      'total', b.total, 'paid', b.paid, 'left', b.left_to_pay, 'due', b.due, 'waiting', b.waiting, 'state', b.state,
      'has_warden', public.pg_has_warden(b.property_id),
      'warden', (select public.first_name(m.user_id) from public.membership_properties mp
                 join public.memberships m on m.id = mp.membership_id and m.status = 'active' and m.role = 'warden'
                 where mp.property_id = b.property_id order by m.created_at limit 1),
      'request', public.request_json(b),
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'description', l.description, 'amount', l.amount,
                  'cancelled', exists (select 1 from public.invoice_lines c where c.cancels_line_id = l.id)) order by l.created_at, l.id), '[]')
                from public.invoice_lines l where l.invoice_id = b.invoice_id),
      'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'request_id', p.request_id, 'amount', p.amount, 'method', p.method,
                    'status', p.status, 'sent_at', coalesce(p.sent_at, p.created_at), 'decided_at', p.decided_at) order by p.created_at, p.id), '[]')
                   from public.payments p where p.invoice_id = b.invoice_id),
      'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'role', e.role, 'by', public.first_name(e.by_user), 'amount', e.amount,
                   'note', e.note, 'details', e.details, 'at', e.created_at) order by e.created_at, e.id), '[]')
                 from (select * from public.bill_events x where x.invoice_id = b.invoice_id order by x.created_at desc, x.id desc limit 100) e))
    from public.tenancies t
    join public.tenants n on n.id = t.tenant_id
    left join lateral (
      select f.name as floor, r.name as room, d.label as bed
      from public.bed_assignments x join public.beds d on d.id = x.bed_id join public.rooms r on r.id = d.room_id
      join public.floors f on f.id = r.floor_id
      where x.tenancy_id = t.id and x.status <> 'cancelled'
      order by (x.from_date > public.today_ist()), x.from_date desc limit 1) a on true
    where t.id = b.tenancy_id);
end;
$$;

-- The warden's rent desk: one resident at a time, never a total. No screenshots.
create function public.warden_desk(p_property_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.properties p
                 where p.id = p_property_id and p.id in (select public.auth_property_ids(p.org_id))) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  return (
    with places as materialized (
      select distinct on (p.tenancy_id) p.tenancy_id, p.room, p.bed
      from public.bed_people p where p.property_id = p_property_id order by p.tenancy_id, p.joining_on nulls first
    ), bills as materialized (
      select s.*, n.full_name as name, p.room, p.bed
      from public.bill_status s
      join public.tenancies t on t.id = s.tenancy_id and t.status = 'active'
      join public.tenants n on n.id = t.tenant_id
      left join places p on p.tenancy_id = s.tenancy_id
      where s.property_id = p_property_id and (s.left_to_pay > 0 or s.flagged_at is not null)
    )
    select jsonb_build_object(
      'bills', (select coalesce(jsonb_agg(jsonb_build_object('invoice_id', b.invoice_id, 'tenancy_id', b.tenancy_id, 'name', b.name,
          'room', b.room, 'bed', b.bed, 'bill', public.bill_name(b.kind, b.period_from, b.due_date), 'total', b.total, 'left', b.left_to_pay,
          'cash', b.cash, 'cash_by', public.first_name(b.cash_by), 'due', b.due, 'state', b.state, 'claimed', b.claimed_at is not null,
          'cash_confirmed', b.cash_confirmed_at is not null, 'disputed', b.disputed_at is not null,
          'flag', case when b.flagged_at is not null then jsonb_build_object('request_id', b.request_id, 'reason', b.flag_reason,
            'note', b.flag_note, 'at', b.flagged_at, 'reply', b.reply_note, 'closed', b.reply_closed, 'replied_at', b.replied_at) end)
          order by b.due_date, b.room, b.name), '[]') from bills b),
      -- What they took themselves and the owner hasn't approved.
      'holding', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', public.wa_resident_name(w.tenancy_id), 'room', p.room,
          'amount', w.amount, 'on', w.on_date) order by w.at desc), '[]')
        from public.warden_cash w left join places p on p.tenancy_id = w.tenancy_id
        where w.property_id = p_property_id and w.warden_id = auth.uid())));
end;
$$;

create or replace function public.tenant_view(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
  v_billed bigint;
  v_paid bigint;
begin
  if v.id is null then
    return null;
  end if;
  select coalesce(sum(amount), 0) into v_billed from public.invoice_lines where tenancy_id = v.id;
  select coalesce(sum(amount), 0) into v_paid from public.payments where tenancy_id = v.id and status = 'confirmed';

  return jsonb_build_object(
    'pg_name', (select name from public.organizations where id = v.org_id),
    'property', (select jsonb_build_object('name', p.name, 'city', p.city) from public.properties p where p.id = v.property_id),
    'tenant_name', (select full_name from public.tenants where id = v.tenant_id),
    'place', (
      select 'Room ' || r.name || ' · ' || b.label
      from public.bed_assignments a
      join public.beds b on b.id = a.bed_id
      join public.rooms r on r.id = b.room_id
      where a.tenancy_id = v.id and a.status <> 'cancelled'
      order by a.from_date desc limit 1),
    'join_date', v.join_date,
    'move_out_date', v.move_out_date,
    'has_warden', public.pg_has_warden(v.property_id),
    'due', greatest(v_billed - v_paid, 0),
    'advance', greatest(v_paid - v_billed, 0),
    'oldest_due', (select min(due_date) from public.invoice_balances where tenancy_id = v.id and outstanding > 0),
    'upi', null,
    'bills', coalesce((
      select jsonb_agg(x order by x.due_date desc)
      from (
        select s.invoice_id as id, s.kind, s.period_from, s.period_to, s.due_date, s.total, s.left_to_pay as outstanding,
               s.paid, s.waiting, s.due, s.state, s.sent_at, s.cash, public.first_name(s.cash_by) as cash_by, s.rest, s.screenshots,
               s.claimed_at is not null as claimed, s.cash_confirmed_at is not null as cash_confirmed, s.disputed_at is not null as disputed,
               -- Why it is being checked, never the notes about it.
               s.flag_reason,
               coalesce(s.asked_reason, case when s.state in ('not_paid', 'part_paid') then (
                 select case when e.kind = 'sent_back' then e.note end from public.bill_events e
                 where e.invoice_id = s.invoice_id and e.kind in ('sent_back', 'cash_recorded', 'cash_claimed', 'screenshot_sent', 'approved', 'cash_approved')
                 order by e.created_at desc, e.id desc limit 1) end) as asked_reason,
               (select coalesce(jsonb_agg(jsonb_build_object('payment_id', y.first, 'amount', y.amount, 'sent_at', y.sent_at, 'approved_at', y.approved_at) order by y.approved_at), '[]'::jsonb)
                from (select (array_agg(p.id order by p.created_at, p.id))[1] as first, sum(p.amount) as amount,
                             min(coalesce(p.sent_at, p.created_at)) as sent_at, max(p.decided_at) as approved_at
                      from public.payments p where p.invoice_id = s.invoice_id and p.status = 'confirmed' and p.method <> 'deposit'
                      group by coalesce(p.request_id, p.id)) y) as approved,
               (select coalesce(jsonb_agg(jsonb_build_object(
                         'description', l.description, 'amount', l.amount,
                         'cancelled', exists (select 1 from public.invoice_lines c where c.cancels_line_id = l.id))
                       order by l.created_at, l.id), '[]'::jsonb)
                from public.invoice_lines l where l.invoice_id = s.invoice_id) as lines
        from public.bill_status s where s.tenancy_id = v.id
        -- Unpaid ones are never left out for newer paid ones.
        order by (s.left_to_pay > 0) desc, s.due_date desc limit 12
      ) x), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(x order by x.created_at desc)
      from (
        select p.amount, p.method, p.upi_ref, p.paid_on, p.status, p.created_at
        from public.payments p where p.tenancy_id = v.id
        order by p.created_at desc limit 10
      ) x), '[]'::jsonb)
  );
end;
$$;

-- As before, with both parts of a payment.
create or replace function public.tenant_receipt_numbers(p_token text)
returns table (payment_id uuid, number integer, amount bigint, paid_on date, cancelled boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.payment_id, r.number,
    case when p.request_id is null then p.amount
         else (select sum(y.amount)::bigint from public.payments y where y.request_id = p.request_id) end,
    p.paid_on, p.status = 'rejected'
  from public.receipts r
  join public.payments p on p.id = r.payment_id
  where p.tenancy_id = (public.tenancy_for_token(p_token)).id
  order by r.number desc
  limit 24;
$$;

revoke all on function public.rent_month(uuid, date), public.payments_to_check(uuid), public.bill_name(public.invoice_kind, date, date),
  public.first_name(uuid), public.request_json(public.bill_status), public.rent_desk(uuid, date), public.owner_bill(uuid), public.warden_desk(uuid)
  from public, anon, authenticated;
grant execute on function public.rent_month(uuid, date), public.payments_to_check(uuid), public.rent_desk(uuid, date),
  public.owner_bill(uuid), public.warden_desk(uuid) to authenticated;



-- 5. WhatsApp: a message for each event, about the row in bill_events ---------------------------------------------------

-- Payments are decided on the web, where the screenshot is.
drop trigger payments_wa_alert on public.payments;
drop trigger cash_handovers_wa_alert on public.cash_handovers;

create function public.wa_bill_templates(p_kind text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  -- Each one checks for itself whether it applies.
  select case p_kind
    when 'to_owner' then array['payment_to_check'] when 'cash_disputed' then array['cash_wrong'] when 'replied' then array['flag_reply']
    when 'flagged' then array['payment_flagged'] when 'cash_claimed' then array['cash_claimed']
    when 'cash_recorded' then array['cash_to_confirm', 'cash_rest_due'] when 'cash_changed' then array['cash_to_confirm', 'cash_rest_due']
    when 'approved' then array['payment_approved'] when 'cash_approved' then array['cash_approved']
    when 'owner_cash' then array['payment_approved', 'cash_approved']
    when 'asked_again' then array['proof_again'] when 'sent_back' then array['proof_again']
    when 'bill_changed' then array['bill_updated'] else '{}' end;
$$;

-- What a "View" button opens: the receipt, or the bill.
create function public.wa_about(p_template text, p_about uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_template = 'new_tenant' then (select r.tenancy_id from public.rate_decisions r where r.id = p_about)
    when p_template = 'payment_approved' then (
      select coalesce((e.details ->> 'payment_id')::uuid,
        (select p.id from public.payments p where p.request_id = e.request_id order by p.created_at, p.id limit 1))
      from public.bill_events e where e.id = p_about)
    else coalesce((select e.invoice_id from public.bill_events e where e.id = p_about), p_about) end;
$$;


CREATE OR REPLACE FUNCTION public.wa_alert_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t text;
begin
  -- Each one checks for itself whether it applies.
  foreach t in array case tg_table_name
    when 'bill_events' then public.wa_bill_templates(to_jsonb(new) ->> 'kind')
    when 'rate_decisions' then array['new_tenant']
    when 'complaints' then array['complaint_new', 'complaint_fixed'] end
  loop
    perform public.wa_alert_for(t, new.id);
  end loop;
  return null;
exception when others then
  -- A message must never stop a payment or complaint from being saved.
  -- wa_find_missing_alerts creates it within 5 minutes.
  raise warning 'wa alert not queued: %', sqlstate;
  return null;
end;
$function$
;
create trigger bill_events_wa_alert after insert on public.bill_events
  for each row execute function public.wa_alert_trigger();

-- Whether a message is still worth sending. Null: it isn't.
CREATE OR REPLACE FUNCTION public.wa_event(p_template text, p_about uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return (
  select case p_template
    when 'payment_to_check' then (
      select v.id::text from public.bill_events v cross join lateral public.bill_now(v.invoice_id) b
      where v.id = p_about and b.request_id = v.request_id and b.state = 'waiting' and v.id = (
        select x.id from public.bill_events x where x.request_id = v.request_id and x.kind = 'to_owner' order by x.created_at desc, x.id desc limit 1))
    when 'cash_wrong' then (
      select v.id::text from public.bill_events v join public.rent_requests r on r.id = v.request_id
      where v.id = p_about and r.status = 'open' and r.disputed_at is not null and r.flagged_at is null)
    when 'flag_reply' then (
      select v.id::text from public.bill_events v join public.rent_requests r on r.id = v.request_id
      where v.id = p_about and r.status = 'open' and r.replied_at is not null and v.created_at >= r.flagged_at)
    when 'payment_flagged' then (
      select v.id::text from public.bill_events v join public.rent_requests r on r.id = v.request_id
      where v.id = p_about and r.status = 'open' and r.flagged_at is not null and r.replied_at is null and v.created_at >= r.flagged_at)
    when 'cash_claimed' then (
      select v.id::text from public.bill_events v join public.rent_requests r on r.id = v.request_id
      where v.id = p_about and r.status = 'open' and r.claimed_at is not null and r.flagged_at is null)
    when 'cash_to_confirm' then (
      select v.id::text from public.bill_events v cross join lateral public.bill_now(v.invoice_id) b
      where v.id = p_about and b.request_id = v.request_id and b.state = 'waiting' and b.cash = v.amount and b.rest = 0
        and b.cash_confirmed_at is null)
    when 'cash_rest_due' then (
      select v.id::text from public.bill_events v cross join lateral public.bill_now(v.invoice_id) b
      where v.id = p_about and b.request_id = v.request_id and b.state = 'part_cash' and b.cash = v.amount)
    when 'new_tenant' then (
      select r.id::text from public.rate_decisions r join public.tenancies t on t.id = r.tenancy_id
      where r.id = p_about and r.status = 'waiting' and t.status <> 'cancelled')
    when 'complaint_new' then (
      select c.id || ':' || extract(epoch from c.opened_at) from public.complaints c
      where c.id = p_about and c.status = 'open')
    when 'complaint_late' then (
      select c.id || ':' || extract(epoch from c.opened_at) from public.complaints c
      where c.id = p_about and c.status <> 'fixed' and c.opened_at <= now() - interval '48 hours')
    -- News, not a task: not worth sending after a few days.
    when 'payment_approved' then (
      select v.id::text from public.bill_events v
      where v.id = p_about and v.created_at > now() - interval '3 days' and (v.details ->> 'left')::bigint = 0
        and exists (select 1 from public.payments p where p.id = public.wa_about('payment_approved', v.id) and p.status = 'confirmed'))
    when 'cash_approved' then (
      select v.id::text from public.bill_events v
      where v.id = p_about and v.created_at > now() - interval '3 days' and (v.details ->> 'left')::bigint > 0
        and exists (select 1 from public.payments p where p.id = public.wa_about('payment_approved', v.id) and p.status = 'confirmed'))
    when 'proof_again' then (
      select v.id::text from public.bill_events v cross join lateral public.bill_now(v.invoice_id) b
      where v.id = p_about and v.created_at > now() - interval '3 days'
        and b.state in ('screenshot_needed', 'not_paid', 'part_paid'))
    -- One message for one change; the last one if it was changed again.
    when 'bill_updated' then (
      select v.id::text from public.bill_events v
      where v.id = p_about and v.created_at > now() - interval '3 days' and (v.details ->> 'quiet')::boolean is not true
        and not exists (select 1 from public.bill_events x
                        where x.invoice_id = v.invoice_id and x.kind = 'bill_changed' and (x.created_at, x.id) > (v.created_at, v.id)))
    when 'complaint_fixed' then (
      select c.id || ':' || extract(epoch from c.fixed_at) from public.complaints c
      where c.id = p_about and c.status = 'fixed' and c.fixed_at > now() - interval '3 days')
    -- Not once they sent something: nothing is asked for twice.
    when 'rent_due' then (
      select b.invoice_id::text from public.bill_status b join public.tenancies t on t.id = b.tenancy_id
      where b.invoice_id = p_about and b.tenancy_id = (select i.tenancy_id from public.invoices i where i.id = p_about)
        and b.kind = 'rent' and t.status = 'active'
        and (t.move_out_date is null or t.move_out_date >= public.today_ist())
        and public.today_ist() between b.due_date - 3 + public.wa_rent_day(t.id) and b.due_date
        and b.state in ('not_paid', 'part_paid')
        -- An entry from before that would clear it waits for the owner.
        and (select sum(o.due) from public.bill_status o where o.tenancy_id = t.id and o.due_date <= b.due_date)
            > (select coalesce(sum(p.amount), 0) from public.payments p where p.tenancy_id = t.id and p.status = 'pending'))
  end);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_params(p_template text, p_about uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return (
  select case
    when p_template = 'new_tenant' then (
      select jsonb_build_object('pg', g.name, 'name', public.wa_resident_name(r.tenancy_id), 'room', public.wa_room_of(r.tenancy_id),
        'phone', (select x.phone from public.tenants x where x.id = t.tenant_id), 'rent', r.offered_rent, 'standard', r.standard_rent, 'date', t.join_date,
        'deposit', (select i.deposit from public.invites i where i.id = r.invite_id))
      from public.rate_decisions r join public.tenancies t on t.id = r.tenancy_id
      join public.properties g on g.id = r.property_id where r.id = p_about)
    when p_template in ('complaint_new', 'complaint_late', 'complaint_fixed') then (
      select jsonb_build_object('pg', g.name, 'name', public.wa_resident_name(c.tenancy_id), 'room', public.wa_room_of(c.tenancy_id),
        'note', c.note)
      from public.complaints c join public.properties g on g.id = c.property_id where c.id = p_about)
    when p_template = 'rent_due' then (
      select jsonb_build_object('pg', g.name, 'name', public.wa_resident_name(b.tenancy_id), 'amount', b.due,
        'month', b.period_from, 'date', b.due_date, 'paid', b.total - b.due,
        'fee', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = b.invoice_id
                and (l.kind = 'late_fee' or l.cancels_line_id in (select f.id from public.invoice_lines f where f.invoice_id = b.invoice_id and f.kind = 'late_fee'))),
        'total', b.total)
      from public.bill_status b join public.properties g on g.id = b.property_id
      where b.invoice_id = p_about and b.tenancy_id = (select i.tenancy_id from public.invoices i where i.id = p_about))
    else (
      select jsonb_build_object('pg', g.name, 'name', public.wa_resident_name(v.tenancy_id), 'room', public.wa_room_of(v.tenancy_id),
        'kind', b.kind, 'month', b.period_from, 'date', b.due_date, 'amount', coalesce(v.amount, b.left_to_pay), 'total', b.total,
        'left', b.left_to_pay, 'rest', b.rest, 'by', coalesce(public.first_name(v.by_user), 'your PG'), 'note', v.note,
        'reason', v.details ->> 'reason')
      from public.bill_events v cross join lateral public.bill_now(v.invoice_id) b join public.properties g on g.id = v.property_id
      where v.id = p_about)
  end);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_alert_for(p_template text, p_about uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event text := public.wa_event(p_template, p_about);
  v record;
  n integer := 0;
begin
  if v_event is null or exists (
       select 1 from public.wa_messages m
       where m.kind = 'alert' and m.about_id = p_about and m.template = p_template
         and starts_with(m.dedupe_key, p_template || ':' || v_event || ':')
         and m.send_status not in ('failed', 'skipped')) then
    return 0;
  end if;
  case p_template
    when 'payment_to_check', 'cash_wrong', 'flag_reply', 'payment_flagged', 'cash_claimed' then
      select * into v from public.bill_events where id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id,
        case when p_template in ('payment_flagged', 'cash_claimed') then 'warden' else 'owner' end::public.membership_role,
        p_template, v_event, p_about, v.created_at, v.by_user, null);
    when 'cash_to_confirm', 'cash_rest_due', 'payment_approved', 'cash_approved', 'proof_again', 'bill_updated' then
      select * into v from public.bill_events where id = p_about;
      n := public.wa_queue_resident(v.tenancy_id, p_template, v_event, p_about, v.created_at);
    when 'new_tenant' then
      select * into v from public.rate_decisions where id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about, v.created_at, null, null);
    when 'complaint_late' then
      select * into v from public.complaints where id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about, v.opened_at + interval '48 hours', null, null);
    when 'complaint_new' then
      select * into v from public.complaints where id = p_about;
      -- To the warden; if none can get it, to the owner. Not to whoever raised or reopened it.
      if v.opened_by <> 'warden' then
        n := public.wa_queue_alert(v.org_id, v.property_id, 'warden', p_template, v_event, p_about, v.opened_at, null, null);
        if n = 0 and v.opened_by <> 'owner' then
          n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about, v.opened_at, null, null);
        end if;
      end if;
    when 'complaint_fixed' then
      select * into v from public.complaints where id = p_about;
      n := public.wa_queue_resident(v.tenancy_id, p_template, v_event, p_about, v.fixed_at);
    when 'rent_due' then
      select * into v from public.invoices where id = p_about;
      -- The event is today's message, not the day the bill was made.
      n := public.wa_queue_resident(v.tenancy_id, p_template, v_event, p_about, now());
  end case;
  return n;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_find_missing_alerts(p_seconds integer DEFAULT 60)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v record;
  n integer := 0;
  v_until timestamptz := clock_timestamp() + make_interval(secs => p_seconds);
begin
  for v in
    with pgs as (
      select a.property_id, min(greatest(a.created_at, i.alerts_since)) as since
      from public.wa_pg_access a
      join public.wa_identities i on i.user_id = a.user_id and i.wa_id is not null and i.alerts_on
      where public.wa_on(a.property_id, 'messages')
      group by a.property_id
    ), stays as (
      select t.id, r.agreed_at
      from public.wa_residents r
      join public.tenancies t on t.tenant_id = r.tenant_id and t.status = 'active'
      where r.stopped_at is null and public.wa_on(t.property_id, 'messages')
    ), found as (
      -- What still waits, however old; and news of the last 3 days.
      select x.template, e.id
        from public.bill_events e
        cross join lateral unnest(public.wa_bill_templates(e.kind)) as x(template)
        left join public.rent_requests q on q.id = e.request_id
        where (q.status = 'open' or e.created_at >= now() - interval '3 days')
          and (exists (select 1 from pgs where pgs.property_id = e.property_id and e.created_at >= pgs.since)
            or exists (select 1 from stays where stays.id = e.tenancy_id and e.created_at >= stays.agreed_at))
          and public.wa_event(x.template, e.id) is not null
      union all
      select 'new_tenant', r.id from public.rate_decisions r join pgs using (property_id)
        where r.status = 'waiting' and r.created_at >= pgs.since
      union all
      select 'complaint_new', c.id from public.complaints c join pgs using (property_id)
        where c.status = 'open' and c.opened_at >= pgs.since
      union all
      select 'complaint_late', c.id from public.complaints c join pgs using (property_id)
        where c.status <> 'fixed' and c.opened_at <= now() - interval '48 hours'
          and c.opened_at + interval '48 hours' >= pgs.since
      union all
      select 'complaint_fixed', c.id from public.complaints c join stays on stays.id = c.tenancy_id
        where c.status = 'fixed' and c.fixed_at >= greatest(stays.agreed_at, now() - interval '3 days')
      union all
      select 'rent_due', i.id from public.invoices i join stays on stays.id = i.tenancy_id
        where i.kind = 'rent' and i.due_date between public.today_ist() and public.today_ist() + 3
          -- Asked here for all at once: one by one, bills already paid took longer than those to send.
          and exists (
            select 1 from public.invoice_balances b
            where b.tenancy_id = i.tenancy_id and b.id = i.id and b.outstanding > 0)
    )
    select f.* from found f
    -- Sent already; only a reopened complaint can need a second one.
    where f.template like 'complaint%' or not exists (
      select 1 from public.wa_messages m
      where m.kind = 'alert' and m.about_id = f.id and m.template = f.template and m.send_status not in ('failed', 'skipped'))
    -- Rent last. In any order, so that a run that ends early leaves nothing out for good.
    order by f.template = 'rent_due', random()
  loop
    exit when clock_timestamp() >= v_until;
    begin
      n := n + public.wa_alert_for(v.template, v.id);
    exception when others then
      raise warning 'wa missing alert not queued: %', sqlstate;
    end;
  end loop;
  return n;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_queue_alert(p_org_id uuid, p_property_id uuid, p_role membership_role, p_template text, p_event text, p_about uuid, p_raised timestamp with time zone, p_actor uuid, p_only uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
begin
  insert into public.wa_messages as m
    (direction, wa_id, org_id, property_id, identity_id, kind, template, params, send_status, next_try_at,
     dedupe_key, about_id, priority)
  select 'out', i.wa_id, s.org_id, s.property_id, i.id, 'alert', p_template,
         public.wa_params(p_template, p_about), 'queued', now(),
         p_template || ':' || p_event || ':' || i.user_id, p_about,
         case when p_template in ('payment_to_check', 'cash_wrong', 'flag_reply', 'new_tenant') then 1 else 2 end
  from public.wa_pg_access a
  join public.wa_identities i on i.user_id = a.user_id
  cross join lateral public.wa_seats(a.user_id) s
  where a.org_id = p_org_id and a.property_id = p_property_id and a.role = p_role
    and s.property_id = a.property_id and public.wa_on(a.property_id, 'messages')
    and i.wa_id is not null and i.alerts_on
    and p_raised >= i.alerts_since and p_raised >= a.created_at
    and i.user_id is distinct from p_actor
    and (p_only is null or i.user_id = p_only)
  -- Dealt with once, and waiting again (a complaint back to open).
  on conflict (dedupe_key) do update
    set send_status = 'queued', next_try_at = now(), attempts = 0, first_try_at = null, stuck = false,
        error = null, wa_message_id = null, updated_at = now()
    where m.send_status = 'skipped';
  get diagnostics n = row_count;
  return n;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_claim_alerts_if(p_open boolean, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  g        public.wa_settings;
  v        public.wa_messages;
  v_to     text;
  v_wrote  boolean;
  v_placed boolean;
  v_used   integer;
  v_n      integer := 0;
  v_ids    uuid[];
  v_out    jsonb := '[]'::jsonb;
begin
  if not p_open then
    return v_out;
  end if;
  -- One at a time, or two senders would both take the last place. Waiting here on a rent day used up the
  -- connections that replies need: whoever comes second gets null, and asks again in a moment.
  if not pg_try_advisory_xact_lock(hashtext('wa_claim_alerts')) then
    return null;
  end if;
  v_ids := public.wa_tidy_alerts(false);
  select * into g from public.wa_settings;
  select count(distinct wa_id) into v_used from public.wa_messages where place_at > now() - interval '24 hours';

  -- Approvals first, rent last, then oldest. A claim whose sender died is free again after 5 minutes.
  for v in
    select * from public.wa_messages
    where id = any (v_ids) and send_status in ('queued', 'reserved', 'unclear') and next_try_at <= now()
    order by priority, created_at, seq
    for update skip locked
  loop
    exit when v_n >= least(greatest(coalesce(p_limit, 20), 1), 50);
    v_to := coalesce(   -- their phone may have changed
      (select i.wa_id from public.wa_identities i where i.id = v.identity_id),
      (select substr(x.phone, 2) from public.tenancies t join public.tenants x on x.id = t.tenant_id where t.id = v.tenancy_id),
      v.wa_id);
    v_wrote := exists (select 1 from public.wa_messages m
                       where m.wa_id = v_to and m.direction = 'in' and m.created_at > now() - interval '24 hours');
    v_placed := exists (select 1 from public.wa_messages m
                        where m.wa_id = v_to and m.place_at > now() - interval '24 hours');
    if not (v_wrote or v_placed) then
      if v_used >= g.people_limit - (case when v.priority = 1 then 0 else g.approval_places end) then
        -- No place left. Rent can wait while there is another day before it is due.
        update public.wa_messages
        set send_status = x.status, updated_at = now(),
            next_try_at = case x.status when 'email' then now()
              else case when x.wait then public.wa_next_morning() else now() + interval '15 minutes' end end
        from (select w.wait, case when not w.wait and public.wa_email_of(v.id) is not null then 'email' else 'queued' end as status
              from (select v.template = 'rent_due' and coalesce(
                      (select public.today_ist() + 1 < i.due_date from public.invoices i where i.id = v.about_id), false) as wait) w) x
        where id = v.id;
        continue;
      end if;
      v_used := v_used + 1;
    end if;

    update public.wa_messages m
    set send_status = 'reserved', attempts = least(m.attempts + 1, 30000), next_try_at = now() + interval '5 minutes',
        first_try_at = coalesce(m.first_try_at, now()), updated_at = now(), wa_id = v_to,
        place_at = case when not v_wrote then now() end,
        params = coalesce(public.wa_params(m.template, m.about_id), m.params)   -- what is left to pay may have changed
    where m.id = v.id returning m.* into v;
    v_n := v_n + 1;
    v_out := v_out || jsonb_build_object(
      'id', v.id, 'attempt', v.attempts, 'to', v.wa_id, 'template', v.template, 'params', v.params,
      'about', v.about_id, 'pg_id', v.property_id,
      -- One template has no "View" button.
      'code', case when v.template <> 'complaint_fixed' then public.wa_new_code(v.id) end);
  end loop;
  return v_out;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_open_view(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v record;
  v_role public.membership_role;
begin
  if p_code !~ '^[A-Za-z0-9_-]{32}$' then
    return '{"state":"gone"}'::jsonb;
  end if;
  select m.template, m.about_id, m.property_id, m.tenancy_id, m.wa_id, m.org_id, c.created_at, i.user_id into v
  from public.wa_view_codes c
  join public.wa_messages m on m.id = c.message_id
  left join public.wa_identities i on i.id = m.identity_id
  where c.code_hash = extensions.digest(p_code, 'sha256') and c.expires_at > now();
  if not found then
    return '{"state":"gone"}'::jsonb;
  end if;

  if v.tenancy_id is not null then
    -- Stops with the private link, and when their number changes.
    if not exists (
         select 1 from public.tenancies t join public.tenants x on x.id = t.tenant_id
         where t.id = v.tenancy_id and t.status <> 'cancelled' and x.phone = '+' || v.wa_id)
       or exists (
         select 1 from public.tenant_links l where l.tenancy_id = v.tenancy_id and l.revoked_at >= v.created_at) then
      return '{"state":"gone"}'::jsonb;
    end if;
    return jsonb_build_object('state', 'resident', 'template', v.template, 'about', public.wa_about(v.template, v.about_id),
      'token', public.stay_token(v.tenancy_id, coalesce(
        (select l.created_by from public.tenant_links l where l.tenancy_id = v.tenancy_id order by l.version desc limit 1),
        (select b.user_id from public.memberships b where b.org_id = v.org_id and b.role = 'owner' order by b.created_at limit 1))));
  end if;

  if auth.uid() is null then
    return '{"state":"sign_in"}'::jsonb;
  end if;
  select s.role into v_role from public.wa_seats(auth.uid()) s where s.property_id = v.property_id and auth.uid() = v.user_id;
  if v_role is null then
    return '{"state":"other"}'::jsonb;
  end if;
  return jsonb_build_object('state', 'staff', 'role', v_role, 'property_id', v.property_id, 'template', v.template,
    'about', public.wa_about(v.template, v.about_id));
end;
$function$
;

CREATE OR REPLACE FUNCTION public.my_undelivered_alerts(p_property_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (
       select 1 from public.properties p
       where p.id = p_property_id and p.id in (select public.auth_property_ids(p.org_id))) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'template', m.template, 'about_id', case when m.template = 'new_tenant' then m.about_id else public.wa_about(m.template, m.about_id) end, 'params', jsonb_build_object('name', m.params -> 'name', 'room', m.params -> 'room'),
      'reason', case when m.send_status <> 'emailed' and m.error = '131026' then 'number' when m.send_status = 'emailed' then 'emailed' when m.send_status = 'sent' then 'phone' else 'trying' end
    ) order by m.priority, m.created_at)
    from public.wa_identities i
    join public.wa_messages m on m.identity_id = i.id
    cross join lateral public.wa_seats(i.user_id) s
    where i.user_id = auth.uid() and i.wa_id is not null and i.alerts_on
      and s.property_id = p_property_id and public.wa_on(s.property_id, 'messages') and m.property_id = s.property_id
      and m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear', 'sent', 'email', 'emailing', 'emailed')
      -- Never tried: longer than a night, so the sender itself isn't running.
      and (m.stuck or m.send_status = 'emailed' or m.first_try_at < now() - interval '1 hour'
           or (m.first_try_at is null and m.created_at < now() - interval '14 hours'))
      and starts_with(m.dedupe_key, m.template || ':' || public.wa_event(m.template, m.about_id) || ':')
  ), '[]'::jsonb);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_approvals(p_key text, p_message_id uuid, p_page integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_page constant integer := 9;
  v record;
  v_from integer := (greatest(least(coalesce(p_page, 1), 1000), 1) - 1) * c_page;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null then
    return null;
  elsif v.role <> 'owner' then
    return jsonb_build_object('status', 'not_owner');
  end if;
  return (
    with waiting as (
      select 'resident' as what, r.id, r.created_at from public.rate_decisions r join public.tenancies t on t.id = r.tenancy_id
      where r.property_id = v.property_id and r.status = 'waiting' and t.status <> 'cancelled'
    ), page as (
      select w.*, row_number() over (order by w.created_at, w.id) as n from waiting w
      order by w.created_at, w.id offset v_from limit c_page
    )
    select jsonb_build_object('status', 'ok',
      'count', (select count(*) from waiting),
      'more', (select count(*) from waiting) > v_from + c_page,
      'rows', coalesce((select jsonb_agg(public.wa_item(v.user_id, v.property_id, p.what, p.id) order by p.n) from page p), '[]'::jsonb),
      -- Decided on the web only.
      'payments', public.payments_to_check(v.property_id),
      'notices', (select count(*) from public.tenancies t
        where t.property_id = v.property_id and t.notice_request_on is not null and t.move_out_date is null)));
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_item(p_user_id uuid, p_property_id uuid, p_what text, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r       public.rate_decisions;
  v_state text;
  v_by    uuid;
  v_at    timestamptz;
  v_out   jsonb;
begin
  if p_what = 'resident' then
    select d.* into r from public.rate_decisions d join public.tenancies t on t.id = d.tenancy_id
    where d.id = p_id and d.property_id = p_property_id and t.status <> 'cancelled';
    if r.id is null then
      return null;
    end if;
    v_state := r.status;
    v_by := r.decided_by;
    v_at := r.decided_at;
    v_out := jsonb_build_object(
      'name', public.wa_resident_name(r.tenancy_id), 'room', public.wa_room_of(r.tenancy_id), 'tenancy_id', r.tenancy_id,
      'rent', r.offered_rent, 'standard', r.standard_rent,
      'deposit', (select i.deposit from public.invites i where i.id = r.invite_id),
      'joining_on', (select t.join_date from public.tenancies t where t.id = r.tenancy_id),
      'by', case when r.asked_by <> p_user_id then coalesce(
        (select pr.full_name from public.profiles pr where pr.id = r.asked_by), 'your warden') end);
  else
    return null;
  end if;

  return v_out || jsonb_build_object('what', p_what, 'id', p_id, 'state', v_state) || case when v_state = 'waiting' then '{}'::jsonb
    else jsonb_build_object('handled', jsonb_build_object(
      'by', coalesce((select pr.full_name from public.profiles pr where pr.id = v_by), 'the owner'),
      'me', v_by is not distinct from p_user_id, 'at', v_at,
      'channel', coalesce((
        select l.channel from public.audit_log l
        where l.entity_id = p_id and l.action in ('rate.approved', 'rate.flagged')
        order by l.created_at desc limit 1), 'web'))) end;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_decide(p_key text, p_message_id uuid, p_what text, p_id uuid, p_decision text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v        record;
  v_item   jsonb;
  v_before text;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null or not public.wa_on(v.property_id, 'actions') then
    return null;
  elsif v.role <> 'owner' then
    return jsonb_build_object('status', 'not_owner');
  elsif p_what <> 'resident' or p_decision not in ('approve', 'flag') then
    -- A button from before payments were decided on the web.
    return jsonb_build_object('status', 'stale');
  end if;
  -- We stopped before replying: this tap already did it.
  v_item := (select m.outcome -> 'decided' from public.wa_messages m where m.id = p_message_id);
  if v_item is not null then
    return jsonb_build_object('status', 'done', 'decision', p_decision, 'reason', null, 'item', v_item);
  end if;

  -- The web takes the same locks, in the same order: whoever is second sees it is done.
  perform 1 from public.rate_decisions where id = p_id and property_id = v.property_id for update;
  v_item := public.wa_item(v.user_id, v.property_id, p_what, p_id);
  if v_item is null then
    return jsonb_build_object('status', 'stale');
  elsif v_item ->> 'state' <> 'waiting' and not (v_item ->> 'state' = 'flagged' and p_decision = 'approve') then
    return jsonb_build_object('status', 'handled', 'item', v_item);
  end if;

  begin
    v_before := public.wa_act_as(v.user_id);
    perform public.decide_rate(p_id, p_decision = 'approve');
    perform public.wa_act_done(v_before);
  exception when sqlstate '22023' or sqlstate 'P0002' or sqlstate '42501' then
    return jsonb_build_object('status', 'refused', 'reason', sqlerrm);
  end;
  update public.wa_messages set outcome = coalesce(outcome, '{}'::jsonb) || jsonb_build_object('decided', v_item - 'handled')
  where id = p_message_id;
  return jsonb_build_object('status', 'done', 'decision', p_decision, 'reason', null, 'item', v_item);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_ask_action(p_key text, p_message_id uuid, p_action text, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_max    constant bigint := 10000000;   -- ₹1,00,000
  v        record;
  d        public.wa_pending_actions;
  c        public.complaints;
  b        public.bill_status;
  v_id     uuid;
  v_amount bigint;
  v_person uuid;
  v_day    date;
  v_keep   jsonb;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null or not public.wa_on(v.property_id, 'actions') then
    return null;
  end if;
  v_day := (v.sent_at at time zone 'Asia/Kolkata')::date;

  if p_action = 'complaint_fixed' then
    select * into c from public.complaints
    where id = (p_details ->> 'complaint_id')::uuid and property_id = v.property_id;
    if c.id is null then
      return jsonb_build_object('status', 'gone');
    elsif c.status = 'fixed' then
      return jsonb_build_object('status', 'already_fixed');
    end if;
    v_keep := jsonb_build_object('complaint_id', c.id);

  elsif p_action in ('record_cash', 'cash_draft') then
    if p_details ? 'draft' then
      select * into d from public.wa_pending_actions
      where id = (p_details ->> 'draft')::uuid and action = 'cash_draft'
        and user_id = v.user_id and property_id = v.property_id;
      if d.id is null or v.sent_at >= d.expires_at then
        return jsonb_build_object('status', 'expired');
      end if;
      v_amount := (d.details ->> 'amount')::bigint;
      v_day := (d.details ->> 'paid_on')::date;
    else
      v_amount := (p_details ->> 'amount')::bigint;
    end if;
    if v_amount is null or v_amount <= 0 or v_amount % 100 <> 0 then
      raise exception 'Bad amount' using errcode = '22023';
    end if;
    if v_amount > c_max then
      return jsonb_build_object('status', 'too_much', 'max', c_max);
    end if;
    v_keep := jsonb_build_object('amount', v_amount, 'paid_on', v_day);
    if p_action = 'record_cash' then
      -- Living in, on notice or joining here.
      select t.id into v_person from public.tenancies t
      where t.id = (p_details ->> 'tenancy_id')::uuid and t.property_id = v.property_id
        and public.wa_room_of(t.id) is not null;
      if v_person is null then
        return jsonb_build_object('status', 'gone');
      end if;
      -- Cash is for one bill: the oldest with something left.
      select s.* into b from public.bill_status s where s.tenancy_id = v_person and s.left_to_pay > 0
      order by s.due_date, s.created_at limit 1;
      if b.invoice_id is null then
        return jsonb_build_object('status', 'refused', 'reason', 'They have nothing left to pay');
      elsif b.cash > 0 then
        return jsonb_build_object('status', 'refused', 'reason', 'Cash is already recorded on their oldest bill. Change it on the web');
      elsif v_amount > b.left_to_pay then
        return jsonb_build_object('status', 'refused', 'reason', format('Only ₹%s is left on their oldest bill. Record each bill on its own', b.left_to_pay / 100));
      end if;
      v_keep := v_keep || jsonb_build_object('tenancy_id', v_person, 'invoice_id', b.invoice_id, 'left', b.left_to_pay);
    end if;
  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;

  insert into public.wa_pending_actions as a (org_id, property_id, user_id, action, details, expires_at, asked_by)
  values (v.org_id, v.property_id, v.user_id, p_action, v_keep, now() + interval '15 minutes', p_message_id)
  on conflict (asked_by) do update set expires_at = excluded.expires_at
  returning a.id into v_id;

  if p_action = 'cash_draft' then
    return jsonb_build_object('status', 'draft', 'id', v_id);
  elsif p_action = 'complaint_fixed' then
    return jsonb_build_object('status', 'asked', 'id', v_id, 'action', p_action,
      'note', c.note, 'room', public.wa_room_of(c.tenancy_id));
  end if;
  return jsonb_build_object('status', 'asked', 'id', v_id, 'action', p_action,
    'name', public.wa_resident_name(v_person), 'room', public.wa_room_of(v_person), 'amount', v_amount,
    'repeated', exists (
      select 1 from public.payments p
      where p.tenancy_id = v_person and p.method = 'cash' and p.amount = v_amount
        and p.paid_on = v_day and p.status <> 'rejected'));
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_run_action(p_key text, p_message_id uuid, p_action_id uuid, p_confirm boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v        record;
  a        public.wa_pending_actions;
  v_status text;
  v_id     uuid;
  v_before text;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null or not public.wa_on(v.property_id, 'actions') then
    return null;
  end if;
  -- The lock makes a second tap at the same moment wait, then see it is done.
  select * into a from public.wa_pending_actions
  where id = p_action_id and user_id = v.user_id and property_id = v.property_id and action <> 'cash_draft'
  for update;
  if a.id is null then
    return jsonb_build_object('status', 'stale');
  end if;

  if a.done_at is not null then
    -- The same tap again: we stopped before replying.
    v_status := case when a.closed_by = p_message_id then 'saved' else 'already_saved' end;
  elsif a.cancelled_at is not null then
    v_status := case when a.closed_by = p_message_id or not p_confirm then 'cancelled' else 'was_cancelled' end;
  elsif v.sent_at >= a.expires_at then
    v_status := 'expired';
  elsif not p_confirm then
    update public.wa_pending_actions set cancelled_at = now(), closed_by = p_message_id where id = a.id;
    v_status := 'cancelled';
  else
    begin
      -- Undone by the rollback if the web's rules refuse it.
      v_before := public.wa_act_as(v.user_id);
      case a.action
        when 'record_cash' then
          if a.details ->> 'invoice_id' is null then
            raise exception 'Record it on the web' using errcode = '22023';   -- asked before this release
          elsif v.role = 'owner' then
            v_id := public.owner_received_cash((a.details ->> 'invoice_id')::uuid, (a.details ->> 'amount')::bigint, (a.details ->> 'left')::bigint);
          else
            perform public.warden_record_cash((a.details ->> 'invoice_id')::uuid, (a.details ->> 'amount')::bigint, 0, (a.details ->> 'paid_on')::date);
          end if;
          a.result := jsonb_build_object('payment_id', v_id, 'waiting', v.role <> 'owner');
        when 'complaint_fixed' then
          if exists (select 1 from public.complaints c
                     where c.id = (a.details ->> 'complaint_id')::uuid and c.status = 'fixed') then
            raise exception 'It was already marked fixed' using errcode = '22023';
          end if;
          perform public.update_complaint((a.details ->> 'complaint_id')::uuid, 'fixed', 'Marked fixed on WhatsApp');
          a.result := '{}'::jsonb;
      end case;
      perform public.wa_act_done(v_before);
    exception when sqlstate '22023' or sqlstate 'P0002' or sqlstate '42501' then
      return jsonb_build_object('status', 'refused', 'reason', sqlerrm);
    end;
    update public.wa_pending_actions set done_at = now(), closed_by = p_message_id, result = a.result
    where id = a.id returning * into a;
    v_status := 'saved';
  end if;

  return jsonb_build_object('status', v_status, 'action', a.action, 'at', a.done_at) || case
    when v_status not in ('saved', 'already_saved') then '{}'::jsonb
    when a.action = 'record_cash' then jsonb_build_object(
      'name', public.wa_resident_name((a.details ->> 'tenancy_id')::uuid),
      'amount', (a.details ->> 'amount')::bigint, 'waiting', a.result -> 'waiting')
    else (select jsonb_build_object('note', c.note, 'room', public.wa_room_of(c.tenancy_id))
          from public.complaints c where c.id = (a.details ->> 'complaint_id')::uuid) end;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wa_answer_for(p_property_id uuid, p_user_id uuid, p_role membership_role, p_item text, p_tenancy_id uuid DEFAULT NULL::uuid, p_room text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_max   constant integer := 10;
  v_owner constant boolean := p_role = 'owner';
  v_today date := public.today_ist();
  v_out   jsonb;
begin
  case p_item
  when 'today' then
    select jsonb_build_object(
      'beds', count(*), 'filled', count(*) filter (where b.status in ('occupied', 'on_notice')))
      || case when v_owner then '{}'::jsonb else jsonb_build_object(
        'joining', count(*) filter (where b.status = 'reserved' and b.joining_on <= v_today + 7),
        'leaving', count(*) filter (where b.status = 'on_notice' and b.leaving_on <= v_today + 7)) end
    into v_out from public.bed_status b where b.property_id = p_property_id;
    v_out := v_out || (
      select jsonb_build_object('complaints', count(*),
        'old_complaints', count(*) filter (where c.created_at < now() - interval '48 hours'))
      from public.complaints c where c.property_id = p_property_id and c.status <> 'fixed');
    if v_owner then
      v_out := v_out || jsonb_build_object(
        'collected', (select m.collected from public.rent_month(p_property_id, v_today) m),
        'late', (select count(*) from public.rent_owed(p_property_id) o where o.oldest_due < v_today),
        'overdue', (select coalesce(sum(o.overdue), 0) from public.rent_owed(p_property_id) o),
        'payments', public.payments_to_check(p_property_id),
        'rates', (select count(*) from public.rate_decisions r where r.property_id = p_property_id and r.status = 'waiting'
          and exists (select 1 from public.tenancies t where t.id = r.tenancy_id and t.status <> 'cancelled')),
        'notices', (
          select count(*) from public.tenancies t
          where t.property_id = p_property_id and t.notice_request_on is not null and t.move_out_date is null),
        'residents', (
          select count(*) from public.tenancies t
          where t.property_id = p_property_id and t.status = 'pending'
            and exists (select 1 from public.id_documents d where d.tenancy_id = t.id and d.status = 'uploaded')));
    else
      v_out := v_out || jsonb_build_object('cash_waiting', (
        select count(*) from public.warden_cash w where w.property_id = p_property_id and w.warden_id = p_user_id));
    end if;

  when 'rent_due' then
    select jsonb_build_object('count', count(*),
      'rows', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'room', x.room, 'due', x.due, 'oldest_due', x.oldest_due)
        order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
      || case when v_owner then jsonb_build_object('total', coalesce(sum(x.due), 0)) else '{}'::jsonb end
    into v_out
    from (select o.*, row_number() over (order by o.due desc, o.room, o.name) as n from public.rent_owed(p_property_id) o) x;

  when 'empty_beds' then
    with b as (
      select r.name as room, f.sort as fsort, r.sort as rsort, s.status, exists (
        select 1 from public.invites i where i.bed_id = s.bed_id and i.used_at is null and i.revoked_at is null
          and i.expires_at > now()) as held
      from public.bed_status s join public.rooms r on r.id = s.room_id join public.floors f on f.id = r.floor_id
      where s.property_id = p_property_id
    ), rooms as (
      select room, count(*) as beds, count(*) filter (where held) as held,
             row_number() over (order by min(fsort), min(rsort), room) as n
      from b where status = 'vacant' group by room
    )
    select jsonb_build_object(
      'total', (select count(*) from b where status = 'vacant'),
      'leaving', (select count(*) from b where status = 'on_notice'),
      'rooms', (select count(*) from rooms),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('room', room, 'beds', beds, 'held', held) order by n)
                        from rooms where n <= c_max), '[]'::jsonb))
    into v_out;

  when 'find_resident' then
    -- One person, or everyone in a room and its empty beds.
    select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object(
      'name', x.name, 'room', x.room, 'bed', x.label, 'status', x.status,
      'since', x.join_date, 'joining_on', x.joining_on, 'leaving_on', x.leaving_on,
      'due', o.due, 'oldest_due', o.oldest_due,
      'complaints', (select count(*) from public.complaints c where c.tenancy_id = x.tenancy_id and c.status <> 'fixed')
    ) order by x.label, x.ord, x.joining_on), '[]'::jsonb))
    into v_out
    from (
      select r.name as room, s.label, y.*
      from public.bed_status s
      join public.rooms r on r.id = s.room_id
      cross join lateral (
        select s.tenancy_id, s.tenant_name, case when s.status = 'on_notice' then 'leaving' else 'staying' end,
               s.join_date, null::date, s.leaving_on, 1
        union all
        -- Everyone who has booked it, not only the next one.
        select p.tenancy_id, p.name, 'joining', null, p.joining_on, null, 2
        from public.bed_people p where p.bed_id = s.bed_id and p.joining_on is not null
        union all
        select null, null, case when s.status = 'blocked' then 'blocked' else 'empty' end, null, null, null, 3
      ) as y(tenancy_id, name, status, join_date, joining_on, leaving_on, ord)
      where s.property_id = p_property_id
        and case when p_tenancy_id is not null then y.tenancy_id = p_tenancy_id
                 else r.name = p_room and case when y.ord = 3 then s.status in ('vacant', 'blocked') else y.tenancy_id is not null end end
    ) x
    left join public.rent_owed(p_property_id) o on o.tenancy_id = x.tenancy_id;

  when 'complaints' then
    select jsonb_build_object('count', count(*),
      'rows', coalesce(jsonb_agg(jsonb_build_object('room', x.room, 'category', x.category, 'fixing', x.status = 'in_progress',
        'days', x.days) order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
    into v_out
    from (
      select c.category, c.status, floor(extract(epoch from now() - c.created_at) / 86400)::integer as days,
             row_number() over (order by c.created_at, c.id) as n,
             public.wa_room_of(c.tenancy_id) as room
      from public.complaints c where c.property_id = p_property_id and c.status <> 'fixed'
    ) x;

  when 'cash_with_warden' then
    -- Cash a warden recorded that the owner hasn't confirmed or rejected; handovers included.
    if v_owner then
      select jsonb_build_object('wardens', coalesce(jsonb_agg(jsonb_build_object(
        'name', x.name, 'count', x.n, 'amount', x.amount) order by x.amount desc, x.name), '[]'::jsonb))
      into v_out
      from (
        select coalesce(pr.full_name, 'Warden') as name, count(*) as n, sum(w.amount) as amount
        from public.warden_cash w left join public.profiles pr on pr.id = w.warden_id
        where w.property_id = p_property_id
        group by w.warden_id, pr.full_name
      ) x;
    else
      select jsonb_build_object('count', count(*),
        'rows', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'amount', x.amount, 'paid_on', x.paid_on)
          order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
      into v_out
      from (
        select public.wa_resident_name(w.tenancy_id) as name, w.amount, w.on_date as paid_on,
               row_number() over (order by w.on_date, w.at, w.id) as n
        from public.warden_cash w where w.property_id = p_property_id and w.warden_id = p_user_id
      ) x;
    end if;
  else
    raise exception 'Unknown answer' using errcode = '22023';
  end case;

  return v_out;
end;
$function$
;

revoke all on function public.wa_bill_templates(text), public.wa_about(text, uuid) from public, anon, authenticated;

-- 6. One resident's details, for their page and the PDF: the owner only ------------------------------------------------

create function public.tenant_details(p_tenancy_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.tenancies;
begin
  select * into t from public.tenancies where id = p_tenancy_id;
  if t.id is null or not public.auth_is_owner(t.org_id) then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'tenancy_id', t.id, 'property_id', t.property_id, 'status', t.status,
      'pg', jsonb_build_object('name', g.name, 'address', concat_ws(', ', g.address, g.area, g.city)),
      'name', n.full_name, 'phone', n.phone, 'email', n.email, 'home_town', n.home_town, 'work', n.work,
      'family_name', n.family_name, 'family_relation', n.family_relation, 'family_phone', n.family_phone,
      'floor', a.floor, 'room', a.room, 'bed', a.bed,
      'join_date', t.join_date, 'bill_from', t.bill_from, 'move_out_date', t.move_out_date,
      -- What they pay today; before they move in, what was agreed.
      'rent', coalesce(
        (select m.monthly_rent from public.tenancy_terms m where m.tenancy_id = t.id and m.effective_from <= greatest(public.today_ist(), t.join_date)
         order by m.effective_from desc limit 1),
        (select i.monthly_rent from public.invites i where i.tenancy_id = t.id order by i.created_at desc limit 1)),
      'deposit', coalesce(
        nullif((select sum(l.amount) from public.invoices i join public.invoice_lines l on l.invoice_id = i.id
                where i.tenancy_id = t.id and i.kind = 'deposit'), 0),
        (select i.deposit from public.invites i where i.tenancy_id = t.id order by i.created_at desc limit 1),
        (select sum(d.amount) from public.deposit_ledger d where d.tenancy_id = t.id and d.kind = 'received'))::bigint,
      'deposit_held', greatest(0, coalesce((select sum(case when d.kind = 'received' then d.amount else -d.amount end)
                                            from public.deposit_ledger d where d.tenancy_id = t.id), 0)
        + coalesce((select sum(b.paid) from public.bill_status b where b.tenancy_id = t.id and b.kind = 'deposit'), 0))::bigint,
      'rules_accepted_at', (select max(c.accepted_at) from public.consents c where c.tenancy_id = t.id and c.rules_text is not null),
      'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'type', d.doc_type, 'status', d.status,
                      'content_type', d.content_type, 'uploaded_at', d.uploaded_at) order by d.created_at, d.id), '[]')
                    from public.id_documents d where d.tenancy_id = t.id and d.status in ('uploaded', 'accepted', 'rejected')))
    from public.tenants n
    join public.properties g on g.id = t.property_id
    left join lateral (
      select f.name as floor, r.name as room, d.label as bed
      from public.bed_assignments x join public.beds d on d.id = x.bed_id join public.rooms r on r.id = d.room_id
      join public.floors f on f.id = r.floor_id
      where x.tenancy_id = t.id
      order by (x.status = 'cancelled'), (x.from_date > public.today_ist()), x.from_date desc limit 1) a on true
    where n.id = t.tenant_id);
end;
$$;

-- Written down before the PDF is made: the download, and each document in it. Then their files can be read for 5 minutes.
create function public.log_tenant_pdf(p_tenancy_id uuid)
returns table (doc_id uuid, doc_type public.id_doc_type, storage_path text, content_type text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenancies;
  d public.id_documents;
begin
  select * into t from public.tenancies where id = p_tenancy_id;
  if t.id is null then
    raise exception 'Resident not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(t.org_id);
  perform public.write_audit(t.org_id, 'tenant.pdf_downloaded', 'tenancies', t.id);
  for d in
    select * from public.id_documents x where x.tenancy_id = t.id and x.status in ('uploaded', 'accepted', 'rejected') order by x.created_at, x.id
  loop
    perform public.write_audit(d.org_id, 'id.viewed', 'id_documents', d.id, jsonb_build_object('in', 'pdf'));
    doc_id := d.id;
    doc_type := d.doc_type;
    storage_path := d.storage_path;
    content_type := d.content_type;
    return next;
  end loop;
end;
$$;

revoke all on function public.tenant_details(uuid), public.log_tenant_pdf(uuid) from public, anon, authenticated;
grant execute on function public.tenant_details(uuid), public.log_tenant_pdf(uuid) to authenticated;
