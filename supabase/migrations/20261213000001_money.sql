-- Rent bills and payments (roadmap 1.11, 1.12). Spec: docs/specs/2026-12-13-rent-and-payments/spec.md
-- Financial tables are insert-only (domain rule 6) and readable by the owner only (rule 2).

create type public.invoice_kind as enum ('rent', 'one_off', 'opening');
create type public.invoice_line_kind as enum ('rent', 'addon', 'one_off', 'late_fee', 'opening', 'credit');
create type public.payment_method as enum ('upi', 'cash');
create type public.payment_status as enum ('pending', 'confirmed', 'rejected');
create type public.deposit_kind as enum ('received', 'deduction', 'refund', 'forfeit');

-- First day to bill from; null = the join date. Imports start billing later (1.6).
alter table public.tenancies add column bill_from date;
alter table public.tenancies add constraint tenancies_bill_from_check
  check (bill_from is null or bill_from >= join_date);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.invoices (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  tenancy_id   uuid not null,
  kind         public.invoice_kind not null,
  period_from  date,
  period_to    date,
  due_date     date not null,
  created_by   uuid not null references auth.users (id),
  created_at   timestamptz not null default now(),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id),
  unique (org_id, id),
  -- Domain rule 9: one rent bill per tenancy per period.
  unique (tenancy_id, period_from),
  check ((kind = 'rent') = (period_from is not null and period_to is not null)),
  check (period_to is null or period_to >= period_from)
);
create index invoices_org_property_idx on public.invoices (org_id, property_id);

create table public.invoice_lines (
  id                uuid primary key default public.uuid_v7(),
  org_id            uuid not null,
  invoice_id        uuid not null,
  tenancy_id        uuid not null,
  kind              public.invoice_line_kind not null,
  description       text not null check (length(btrim(description)) between 1 and 120),
  from_date         date,
  to_date           date,
  amount            bigint not null check (amount <> 0 and amount % 100 = 0),
  cancels_line_id   uuid unique references public.invoice_lines (id),
  created_by        uuid not null references auth.users (id),
  created_at        timestamptz not null default now(),
  foreign key (org_id, invoice_id) references public.invoices (org_id, id),
  check ((kind = 'credit') = (amount < 0)),
  check ((kind = 'credit') = (cancels_line_id is not null)),
  check (to_date is null or to_date >= from_date)
);
create index invoice_lines_invoice_idx on public.invoice_lines (invoice_id);
create index invoice_lines_tenancy_idx on public.invoice_lines (tenancy_id);
-- Late fees: at most one line per bill per day, so repeating the run is harmless.
create unique index invoice_lines_late_fee_once on public.invoice_lines (invoice_id, to_date)
  where kind = 'late_fee';

create table public.payments (
  id             uuid primary key default public.uuid_v7(),
  org_id         uuid not null,
  property_id    uuid not null,
  tenancy_id     uuid not null,
  amount         bigint not null check (amount > 0),
  method         public.payment_method not null,
  upi_ref        text check (upi_ref is null or upi_ref ~ '^[A-Z0-9]{6,35}$'),
  paid_on        date not null,
  note           text check (note is null or length(note) <= 200),
  status         public.payment_status not null default 'pending',
  recorded_by    uuid references auth.users (id),       -- null when the tenant submits (1.15)
  recorded_role  text not null check (recorded_role in ('owner', 'warden', 'tenant')),
  decided_by     uuid references auth.users (id),
  decided_at     timestamptz,
  reject_reason  text check (reject_reason is null or length(reject_reason) <= 200),
  created_at     timestamptz not null default now(),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id),
  check (method = 'upi' or upi_ref is null),
  check ((status = 'pending') = (decided_at is null))
);
create index payments_org_property_idx on public.payments (org_id, property_id);
create index payments_tenancy_idx on public.payments (tenancy_id);
-- Domain rule 8: a UPI reference can't be used twice in an org (unless rejected).
create unique index payments_upi_ref_once on public.payments (org_id, upi_ref)
  where upi_ref is not null and status <> 'rejected';

create table public.deposit_ledger (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  tenancy_id   uuid not null,
  kind         public.deposit_kind not null,
  amount       bigint not null check (amount > 0),
  note         text check (note is null or length(note) <= 200),
  on_date      date not null,
  created_by   uuid not null references auth.users (id),
  created_at   timestamptz not null default now(),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id)
);
create index deposit_ledger_tenancy_idx on public.deposit_ledger (tenancy_id);

-- ---------------------------------------------------------------------------
-- Grants and RLS: select only; writes go through the functions below.
-- ---------------------------------------------------------------------------
revoke all on public.invoices, public.invoice_lines, public.payments, public.deposit_ledger
  from anon, authenticated;
grant select on public.invoices, public.invoice_lines, public.payments, public.deposit_ledger
  to authenticated;

alter table public.invoices enable row level security;
alter table public.invoices force row level security;
alter table public.invoice_lines enable row level security;
alter table public.invoice_lines force row level security;
alter table public.payments enable row level security;
alter table public.payments force row level security;
alter table public.deposit_ledger enable row level security;
alter table public.deposit_ledger force row level security;

create policy invoices_select on public.invoices for select to authenticated
  using (public.auth_is_owner(org_id));
create policy invoice_lines_select on public.invoice_lines for select to authenticated
  using (public.auth_is_owner(org_id));
create policy deposit_ledger_select on public.deposit_ledger for select to authenticated
  using (public.auth_is_owner(org_id));
-- Wardens see only their own entries, in their buildings, so they can follow them up.
create policy payments_select on public.payments for select to authenticated
  using (
    public.auth_is_owner(org_id)
    or (recorded_by = auth.uid() and property_id in (select public.auth_property_ids(org_id)))
  );

-- ---------------------------------------------------------------------------
-- Balances: payments applied to bills oldest first (spec "Decisions").
-- ---------------------------------------------------------------------------
create view public.invoice_balances with (security_invoker = true) as
with totals as (
  select i.id, i.org_id, i.property_id, i.tenancy_id, i.kind, i.period_from, i.period_to,
         i.due_date, i.created_at, coalesce(sum(l.amount), 0)::bigint as total
  from public.invoices i
  left join public.invoice_lines l on l.invoice_id = i.id
  group by i.id
),
ordered as (
  select t.*,
         coalesce(sum(greatest(t.total, 0)) over (
           partition by t.tenancy_id order by t.due_date, t.created_at, t.id
           rows between unbounded preceding and 1 preceding), 0)::bigint as billed_before
  from totals t
),
paid as (
  select tenancy_id, sum(amount)::bigint as paid
  from public.payments where status = 'confirmed' group by tenancy_id
),
credits as (
  -- Bills that net below zero (all charges cancelled) add to the money available.
  select tenancy_id, sum(-total)::bigint as credit from totals where total < 0 group by tenancy_id
)
select o.id, o.org_id, o.property_id, o.tenancy_id, o.kind, o.period_from, o.period_to,
       o.due_date, o.created_at, o.total,
       x.paid_amount,
       (greatest(o.total, 0) - x.paid_amount)::bigint as outstanding
from ordered o
left join paid p on p.tenancy_id = o.tenancy_id
left join credits c on c.tenancy_id = o.tenancy_id
cross join lateral (
  select greatest(0, least(greatest(o.total, 0),
           coalesce(p.paid, 0) + coalesce(c.credit, 0) - o.billed_before))::bigint as paid_amount
) x;

create view public.tenancy_balances with (security_invoker = true) as
with billed as (
  select l.tenancy_id, sum(l.amount)::bigint as billed
  from public.invoice_lines l group by l.tenancy_id
),
paid as (
  select tenancy_id, sum(amount)::bigint as paid
  from public.payments where status = 'confirmed' group by tenancy_id
),
oldest as (
  select tenancy_id, min(due_date) as oldest_due
  from public.invoice_balances where outstanding > 0 group by tenancy_id
)
select t.id as tenancy_id, t.org_id, t.property_id,
       coalesce(b.billed, 0) as billed,
       coalesce(p.paid, 0) as paid,
       greatest(coalesce(b.billed, 0) - coalesce(p.paid, 0), 0)::bigint as due,
       greatest(coalesce(p.paid, 0) - coalesce(b.billed, 0), 0)::bigint as advance,
       o.oldest_due
from public.tenancies t
left join billed b on b.tenancy_id = t.id
left join paid p on p.tenancy_id = t.id
left join oldest o on o.tenancy_id = t.id
-- Money: owner only (domain rule 2). tenancies alone would let wardens through.
where t.status <> 'cancelled' and public.auth_is_owner(t.org_id);

revoke all on public.invoice_balances, public.tenancy_balances from anon, authenticated;
grant select on public.invoice_balances, public.tenancy_balances to authenticated;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------
create or replace function public.assert_whole_rupees(p_amount bigint, p_label text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_amount is null or p_amount <= 0 or p_amount % 100 <> 0 then
    raise exception 'Enter % in whole rupees', p_label using errcode = '22023';
  end if;
end;
$$;

create or replace function public.create_rent_invoice(
  p_tenancy_id uuid,
  p_period_from date,
  p_period_to date,
  p_due_date date,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  v_id uuid;
  v_line jsonb;
begin
  if p_period_from is null or p_period_to is null or p_period_to < p_period_from or p_due_date is null then
    raise exception 'The bill dates are not valid' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'A bill needs at least one line' using errcode = '22023';
  end if;

  insert into public.invoices (org_id, property_id, tenancy_id, kind, period_from, period_to, due_date, created_by)
  values (v.org_id, v.property_id, v.id, 'rent', p_period_from, p_period_to, p_due_date, auth.uid())
  on conflict (tenancy_id, period_from) do nothing
  returning id into v_id;
  if v_id is null then
    return null; -- already billed (domain rule 9)
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if v_line ->> 'kind' not in ('rent', 'addon') then
      raise exception 'A rent bill has only rent and add-on lines' using errcode = '22023';
    end if;
    if (v_line ->> 'from')::date < p_period_from or (v_line ->> 'to')::date > p_period_to then
      raise exception 'A line falls outside the bill''s period' using errcode = '22023';
    end if;
    perform public.assert_whole_rupees((v_line ->> 'amount')::bigint, 'each amount');
    insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, created_by)
    values (v.org_id, v_id, v.id, (v_line ->> 'kind')::public.invoice_line_kind, v_line ->> 'description',
            (v_line ->> 'from')::date, (v_line ->> 'to')::date, (v_line ->> 'amount')::bigint, auth.uid());
  end loop;

  perform public.write_audit(v.org_id, 'invoice.created', 'invoices', v_id);
  return v_id;
end;
$$;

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

create or replace function public.add_charge(
  p_tenancy_id uuid,
  p_description text,
  p_amount bigint,
  p_due_date date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  v_text text := btrim(coalesce(p_description, ''));
  v_id uuid;
begin
  if length(v_text) not between 1 and 120 then
    raise exception 'Say what the charge is for' using errcode = '22023';
  end if;
  perform public.assert_whole_rupees(p_amount, 'the amount');
  if p_due_date is null then
    raise exception 'Pick a due date' using errcode = '22023';
  end if;
  insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
  values (v.org_id, v.property_id, v.id, 'one_off', p_due_date, auth.uid())
  returning id into v_id;
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
  values (v.org_id, v_id, v.id, 'one_off', v_text, p_amount, auth.uid());
  perform public.write_audit(v.org_id, 'invoice.charge_added', 'invoices', v_id);
  return v_id;
end;
$$;

create or replace function public.cancel_line(p_line_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.invoice_lines;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_id uuid;
begin
  select * into v_line from public.invoice_lines where id = p_line_id;
  if v_line.id is null then
    raise exception 'Charge not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v_line.org_id);
  if v_line.kind = 'credit' then
    raise exception 'This is already a cancellation' using errcode = '22023';
  end if;
  if length(v_reason) not between 1 and 100 then
    raise exception 'Say why you are cancelling it' using errcode = '22023';
  end if;
  begin
    insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, cancels_line_id, created_by)
    values (v_line.org_id, v_line.invoice_id, v_line.tenancy_id, 'credit', 'Cancelled: ' || v_reason,
            v_line.from_date, v_line.to_date, -v_line.amount, v_line.id, auth.uid())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'This charge is already cancelled' using errcode = '23505';
  end;
  perform public.write_audit(v_line.org_id, 'invoice.line_cancelled', 'invoice_lines', v_line.id);
  return v_id;
end;
$$;

create or replace function public.record_payment(
  p_tenancy_id uuid,
  p_amount bigint,
  p_method public.payment_method,
  p_upi_ref text,
  p_paid_on date,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies;
  v_owner boolean;
  v_ref text := nullif(upper(regexp_replace(coalesce(p_upi_ref, ''), '\s', '', 'g')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  select * into v from public.tenancies where id = p_tenancy_id and status <> 'cancelled';
  if v.id is null or v.property_id not in (select public.auth_property_ids(v.org_id)) then
    raise exception 'Tenant not found' using errcode = 'P0002';
  end if;
  v_owner := public.auth_is_owner(v.org_id);
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter the amount received' using errcode = '22023';
  end if;
  if p_method is null then
    raise exception 'Choose cash or UPI' using errcode = '22023';
  end if;
  if p_method = 'cash' then
    v_ref := null;
  elsif v_ref is null or v_ref !~ '^[A-Z0-9]{6,35}$' then
    raise exception 'Enter the UPI reference number (usually 12 digits)' using errcode = '22023';
  end if;
  if p_paid_on is null or p_paid_on > public.today_ist() then
    raise exception 'The payment date can''t be in the future' using errcode = '22023';
  end if;

  begin
    insert into public.payments (org_id, property_id, tenancy_id, amount, method, upi_ref, paid_on, note,
                                 status, recorded_by, recorded_role, decided_by, decided_at)
    values (v.org_id, v.property_id, v.id, p_amount, p_method, v_ref, p_paid_on, v_note,
            case when v_owner then 'confirmed' else 'pending' end::public.payment_status,
            auth.uid(), case when v_owner then 'owner' else 'warden' end,
            case when v_owner then auth.uid() end, case when v_owner then now() end)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'This UPI reference number is already recorded' using errcode = '23505';
  end;

  perform public.write_audit(v.org_id,
    case when v_owner then 'payment.confirmed' else 'payment.recorded' end, 'payments', v_id,
    jsonb_build_object('method', p_method));
  return v_id;
end;
$$;

create or replace function public.decide_payment(p_payment_id uuid, p_confirm boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payments;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v from public.payments where id = p_payment_id for update;
  if v.id is null then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v.org_id);
  if p_confirm then
    if v.status <> 'pending' then
      raise exception 'This payment is already decided' using errcode = '22023';
    end if;
    update public.payments
       set status = 'confirmed', decided_by = auth.uid(), decided_at = now()
     where id = v.id;
    perform public.write_audit(v.org_id, 'payment.confirmed', 'payments', v.id);
  else
    if v.status = 'rejected' then
      raise exception 'This payment is already marked as not received' using errcode = '22023';
    end if;
    if v_reason is null then
      raise exception 'Say why it isn''t accepted' using errcode = '22023';
    end if;
    update public.payments
       set status = 'rejected', decided_by = auth.uid(), decided_at = now(), reject_reason = left(v_reason, 200)
     where id = v.id;
    perform public.write_audit(v.org_id, 'payment.rejected', 'payments', v.id,
      jsonb_build_object('was', v.status));
  end if;
end;
$$;

revoke execute on function public.assert_whole_rupees(bigint, text) from public, anon, authenticated;
revoke execute on function public.create_rent_invoice(uuid, date, date, date, jsonb) from public, anon;
revoke execute on function public.add_late_fee(uuid, bigint, date) from public, anon;
revoke execute on function public.add_charge(uuid, text, bigint, date) from public, anon;
revoke execute on function public.cancel_line(uuid, text) from public, anon;
revoke execute on function public.record_payment(uuid, bigint, public.payment_method, text, date, text) from public, anon;
revoke execute on function public.decide_payment(uuid, boolean, text) from public, anon;
grant execute on function public.create_rent_invoice(uuid, date, date, date, jsonb) to authenticated;
grant execute on function public.add_late_fee(uuid, bigint, date) to authenticated;
grant execute on function public.add_charge(uuid, text, bigint, date) to authenticated;
grant execute on function public.cancel_line(uuid, text) to authenticated;
grant execute on function public.record_payment(uuid, bigint, public.payment_method, text, date, text) to authenticated;
grant execute on function public.decide_payment(uuid, boolean, text) to authenticated;
