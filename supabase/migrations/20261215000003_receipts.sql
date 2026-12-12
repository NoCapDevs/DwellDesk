-- 1.13 Receipts (printable page until the worker exists). Spec: docs/specs/2026-12-15-receipts/spec.md

create table public.receipts (
  id          uuid primary key default public.uuid_v7(),
  org_id      uuid not null,
  property_id uuid not null,
  payment_id  uuid not null unique references public.payments (id),
  number      integer not null check (number > 0),
  issued_at   timestamptz not null default now(),
  unique (property_id, number)
);
create index receipts_org_idx on public.receipts (org_id);

-- Insert-only (financial): issued by the trigger below; nobody updates or deletes.
-- Revoke first: default privileges would otherwise give anon/authenticated write and TRUNCATE.
revoke all on public.receipts from anon, authenticated;
grant select on public.receipts to authenticated;
alter table public.receipts enable row level security;
alter table public.receipts force row level security;
create policy receipts_select_owner on public.receipts for select to authenticated
  using (public.auth_is_owner(org_id));

-- Every confirmed cash/UPI payment gets the building's next number, in the same transaction.
create or replace function public.issue_receipt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_no integer;
begin
  if new.status <> 'confirmed' or new.method not in ('cash', 'upi') then
    return null;
  end if;
  if exists (select 1 from public.receipts where payment_id = new.id) then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('receipts:' || new.property_id::text, 0));
  select coalesce(max(number), 0) + 1 into v_no from public.receipts where property_id = new.property_id;
  insert into public.receipts (org_id, property_id, payment_id, number)
  values (new.org_id, new.property_id, new.id, v_no);
  return null;
end;
$$;
revoke all on function public.issue_receipt() from public, anon, authenticated;

create trigger payments_issue_receipt
  after insert or update of status on public.payments
  for each row execute function public.issue_receipt();

-- Payments confirmed before receipts existed, in the order they were confirmed.
insert into public.receipts (org_id, property_id, payment_id, number, issued_at)
select org_id, property_id, id,
       row_number() over (partition by property_id order by coalesce(decided_at, created_at), created_at, id),
       coalesce(decided_at, created_at)
from public.payments
where status = 'confirmed' and method in ('cash', 'upi');

-- Everything the receipt page shows. With a token: only that tenancy's payment. Without: owner only.
create or replace function public.receipt_view(p_payment_id uuid, p_token text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.payments;
  r public.receipts;
  v_tok public.tenancies;
begin
  select * into p from public.payments where id = p_payment_id;
  if p.id is null then
    return null;
  end if;
  if p_token is not null then
    v_tok := public.tenancy_for_token(p_token);
    if v_tok.id is null or v_tok.id <> p.tenancy_id then
      return null;
    end if;
  elsif not public.auth_is_owner(p.org_id) then
    return null;
  end if;
  select * into r from public.receipts where payment_id = p.id;
  if r.id is null then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'number', r.number,
      'issued_on', (r.issued_at at time zone 'Asia/Kolkata')::date,
      'cancelled', p.status = 'rejected',
      'amount', p.amount,
      'paid_on', p.paid_on,
      'method', p.method,
      'upi_ref', p.upi_ref,
      'org_name', o.name,
      'building', pr.name,
      'address', pr.address,
      'city', pr.city,
      'tenant_name', tn.full_name,
      'room', (select rm.name from public.bed_assignments a
                 join public.beds b on b.id = a.bed_id join public.rooms rm on rm.id = b.room_id
                where a.tenancy_id = t.id and a.status <> 'cancelled'
                order by a.from_date desc limit 1),
      'bed', (select b.label from public.bed_assignments a join public.beds b on b.id = a.bed_id
               where a.tenancy_id = t.id and a.status <> 'cancelled'
               order by a.from_date desc limit 1)
    )
    from public.tenancies t
    join public.tenants tn on tn.org_id = t.org_id and tn.id = t.tenant_id
    join public.properties pr on pr.id = t.property_id
    join public.organizations o on o.id = t.org_id
    where t.id = p.tenancy_id
  );
end;
$$;

-- The tenant page's list of receipts, newest first.
create or replace function public.tenant_receipt_numbers(p_token text)
returns table (payment_id uuid, number integer, amount bigint, paid_on date, cancelled boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.payment_id, r.number, p.amount, p.paid_on, p.status = 'rejected'
  from public.receipts r
  join public.payments p on p.id = r.payment_id
  where p.tenancy_id = (public.tenancy_for_token(p_token)).id
  order by r.number desc
  limit 24;
$$;

revoke all on function public.receipt_view(uuid, text) from public;
revoke all on function public.tenant_receipt_numbers(text) from public;
grant execute on function public.receipt_view(uuid, text) to anon, authenticated;
grant execute on function public.tenant_receipt_numbers(text) to anon, authenticated;
