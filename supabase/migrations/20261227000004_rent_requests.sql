-- Rent paid at the desk: proof, the owner's approval, cash, flags, and changing a bill.
-- Spec: docs/specs/2026-12-27-rent-proof/spec.md
-- Today's site keeps working on this: nothing it calls is dropped. The next release does that.

-- 1. No UPI IDs ------------------------------------------------------------------------------------

create or replace function public.property_settings_no_upi()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.upi_id := null;
  new.payee_name := null;
  return new;
end;
$$;
revoke all on function public.property_settings_no_upi() from public, anon, authenticated;
create trigger property_settings_no_upi before insert or update on public.property_settings
  for each row execute function public.property_settings_no_upi();
update public.property_settings set upi_id = null where upi_id is not null or payee_name is not null;

create or replace function public.save_pg_details(
  p_org_id uuid, p_property_id uuid, p_name text, p_place text, p_type public.pg_type, p_upi text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  v_place record;
  v_id    uuid := p_property_id;
begin
  perform public.require_owner(p_org_id);
  if length(v_name) not between 1 and 120 then
    raise exception 'Enter your PG''s name' using errcode = '22023';
  end if;
  if btrim(coalesce(p_place, '')) = '' then
    raise exception 'Enter the area and city' using errcode = '22023';
  end if;
  if p_type is null then
    raise exception 'Pick the kind of PG' using errcode = '22023';
  end if;
  v_place := public.split_place(p_place);

  if v_id is null then
    insert into public.properties (org_id, name, city, area, pg_type, setup_step)
    values (p_org_id, v_name, v_place.city, v_place.area, p_type, 2)
    returning id into v_id;
    insert into public.property_settings (property_id, org_id) values (v_id, p_org_id);
    perform public.write_audit(p_org_id, 'property.created', 'properties', v_id);
  else
    update public.properties
    set name = v_name, city = v_place.city, area = v_place.area, pg_type = p_type,
        setup_step = greatest(setup_step, 2)
    where id = v_id and org_id = p_org_id;
    if not found then
      raise exception 'PG not found' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.go_live(p_property_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := public.require_pg_owner(p_property_id);
  v_missing smallint;
begin
  if exists (select 1 from public.properties where id = p_property_id and live_at is not null) then
    return;
  end if;
  if not exists (select 1 from public.beds where property_id = p_property_id) then
    raise exception 'Add your rooms and beds (step 3)' using errcode = '22023';
  end if;
  select min(sizes.n) into v_missing
  from (select count(*)::smallint as n from public.beds b where b.property_id = p_property_id group by b.room_id) sizes
  where not exists (select 1 from public.standard_rents s
                    where s.property_id = p_property_id and s.beds_per_room = sizes.n);
  if v_missing is not null then
    raise exception 'Enter the rent per bed for % rooms (step 3)',
      case when v_missing = 1 then 'single' else v_missing || '-share' end using errcode = '22023';
  end if;

  update public.property_settings set billing_mode = coalesce(billing_mode, 'calendar')
  where property_id = p_property_id;
  update public.properties set live_at = now(), setup_step = 5 where id = p_property_id;
  perform public.open_residents_link(p_property_id);
  perform public.write_audit(v_org, 'property.live', 'properties', p_property_id);
end;
$$;

-- 2. Tables ----------------------------------------------------------------------------------------

-- What was sent for one bill and waits for the owner. Written only by the functions below.
create table public.rent_requests (
  id                uuid primary key default public.uuid_v7(),
  org_id            uuid not null,
  property_id       uuid not null,
  tenancy_id        uuid not null,
  invoice_id        uuid not null,
  status            text not null default 'open' check (status in ('open', 'approved', 'closed')),
  -- Goes up with every change: the owner approves what they were looking at.
  version           integer not null default 1,
  -- When everything for this bill was first sent. Late fees stop there.
  sent_at           timestamptz,
  cash_amount       bigint check (cash_amount > 0 and cash_amount % 100 = 0),
  cash_by           uuid references auth.users (id),
  cash_at           timestamptz,
  cash_confirmed_at timestamptz,
  -- The tenant says they paid all of it in cash; no warden has recorded it.
  claimed_at        timestamptz,
  disputed_at       timestamptz,
  screenshots       integer not null default 0 check (screenshots >= 0),
  asked_at          timestamptz,
  asked_reason      text check (length(asked_reason) between 1 and 200),
  flag_reason       text check (flag_reason in ('short', 'not_found', 'unclear', 'cash_wrong', 'other')),
  flag_note         text check (length(flag_note) between 1 and 500),
  flagged_at        timestamptz,
  reply_note        text check (length(reply_note) between 1 and 500),
  reply_closed      boolean,
  replied_by        uuid references auth.users (id),
  replied_at        timestamptz,
  decided_by        uuid references auth.users (id),
  decided_at        timestamptz,
  created_at        timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id),
  foreign key (org_id, invoice_id) references public.invoices (org_id, id),
  check ((cash_amount is null) = (cash_at is null) and (cash_amount is null) = (cash_by is null)),
  check ((status = 'open') = (decided_at is null)),
  check ((flagged_at is null) = (flag_reason is null)),
  check (replied_at is null or flagged_at is not null)
);
create unique index rent_requests_one_open on public.rent_requests (invoice_id) where status = 'open';
create index rent_requests_property_idx on public.rent_requests (org_id, property_id) where status = 'open';
create index rent_requests_tenancy_idx on public.rent_requests (tenancy_id);

-- Everything that happened to a bill. Insert-only.
create table public.bill_events (
  id          uuid primary key default public.uuid_v7(),
  org_id      uuid not null,
  property_id uuid not null,
  tenancy_id  uuid not null,
  invoice_id  uuid,
  request_id  uuid,
  kind        text not null check (kind in ('screenshot_sent', 'cash_claimed', 'cash_confirmed', 'cash_disputed',
                'cash_recorded', 'cash_changed', 'cash_removed', 'to_owner', 'flagged', 'unflagged', 'replied',
                'asked_again', 'sent_back', 'approved', 'cash_approved', 'owner_cash', 'undone', 'closed', 'bill_changed')),
  role        text not null check (role in ('owner', 'warden', 'tenant')),
  by_user     uuid references auth.users (id),
  amount      bigint,
  note        text check (length(note) <= 500),
  details     jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at  timestamptz not null default clock_timestamp(),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id),
  foreign key (org_id, invoice_id) references public.invoices (org_id, id),
  foreign key (org_id, request_id) references public.rent_requests (org_id, id)
);
create index bill_events_invoice_idx on public.bill_events (invoice_id, created_at);
create index bill_events_tenancy_idx on public.bill_events (tenancy_id, created_at);
create index bill_events_request_idx on public.bill_events (request_id);
create index bill_events_recent_idx on public.bill_events (created_at);

-- Payment screenshots: private files, like ID photos.
create table public.rent_proofs (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  tenancy_id   uuid not null,
  invoice_id   uuid not null,
  request_id   uuid,
  storage_path text not null unique check (storage_path ~ '^org/[0-9a-f-]{36}/proofs/[0-9a-f-]{36}$'),
  status       text not null default 'awaiting_file' check (status in ('awaiting_file', 'uploaded', 'deleted')),
  uploaded_at  timestamptz,
  deleting_at  timestamptz,
  deleted_at   timestamptz,
  created_at   timestamptz not null default now(),
  foreign key (org_id, tenancy_id) references public.tenancies (org_id, id),
  foreign key (org_id, invoice_id) references public.invoices (org_id, id),
  foreign key (org_id, request_id) references public.rent_requests (org_id, id),
  check ((status = 'deleted') = (deleted_at is not null)),
  check (status <> 'uploaded' or (uploaded_at is not null and request_id is not null))
);
create index rent_proofs_request_idx on public.rent_proofs (request_id);
create index rent_proofs_tenancy_idx on public.rent_proofs (tenancy_id);
create index rent_proofs_invoice_idx on public.rent_proofs (invoice_id);

alter table public.rent_requests enable row level security;
alter table public.rent_requests force row level security;
alter table public.bill_events enable row level security;
alter table public.bill_events force row level security;
alter table public.rent_proofs enable row level security;
alter table public.rent_proofs force row level security;
revoke all on public.rent_requests, public.bill_events, public.rent_proofs from public, anon, authenticated;
grant select on public.rent_requests, public.bill_events, public.rent_proofs to authenticated;
create policy rent_requests_select on public.rent_requests for select to authenticated using (public.auth_is_owner(org_id));
create policy bill_events_select on public.bill_events for select to authenticated using (public.auth_is_owner(org_id));
create policy rent_proofs_select on public.rent_proofs for select to authenticated using (public.auth_is_owner(org_id));

-- A payment names its bill, and what was sent for it. Both times are kept: sent_at and decided_at.
alter table public.payments
  add column invoice_id uuid,
  add column request_id uuid,
  add column sent_at timestamptz,
  add foreign key (org_id, invoice_id) references public.invoices (org_id, id),
  add foreign key (org_id, request_id) references public.rent_requests (org_id, id);
create index payments_invoice_idx on public.payments (invoice_id) where invoice_id is not null;
create index payments_request_idx on public.payments (request_id) where request_id is not null;

-- 3. What a bill has, and its status -----------------------------------------------------------------

-- As before for payments that name no bill: they clear the oldest first. A payment that names its bill
-- clears that one; what is over joins the rest.
create or replace view public.invoice_balances with (security_invoker = true) as
select o.id, o.org_id, o.property_id, o.tenancy_id, o.kind, o.period_from, o.period_to, o.due_date, o.created_at, o.total,
  x.paid_amount, greatest(o.total, 0::bigint) - x.paid_amount as outstanding
from (
  select t.*,
    coalesce(sum(greatest(t.total, 0::bigint) - t.own) over (
      partition by t.org_id, t.property_id, t.tenancy_id order by t.due_date, t.created_at, t.id
      rows between unbounded preceding and 1 preceding), 0)::bigint as needed_before,
    coalesce(sum(t.own) over (partition by t.org_id, t.property_id, t.tenancy_id), 0)::bigint as all_own,
    coalesce(sum(-t.total) filter (where t.total < 0) over (partition by t.org_id, t.property_id, t.tenancy_id), 0)::bigint as credit
  from (
    select i.id, i.org_id, i.property_id, i.tenancy_id, i.kind, i.period_from, i.period_to, i.due_date, i.created_at,
      l.total, least(greatest(l.total, 0::bigint), p.paid) as own
    from public.invoices i
    cross join lateral (
      select coalesce(sum(x.amount), 0)::bigint as total from public.invoice_lines x where x.invoice_id = i.id) l
    cross join lateral (
      select coalesce(sum(y.amount), 0)::bigint as paid from public.payments y
      where y.invoice_id = i.id and y.status = 'confirmed') p) t) o
cross join lateral (
  select coalesce(sum(p.amount), 0)::bigint as paid from public.payments p
  where p.tenancy_id = o.tenancy_id and p.status = 'confirmed') p
cross join lateral (
  select o.own + greatest(0::bigint, least(greatest(o.total, 0::bigint) - o.own,
    p.paid - o.all_own + o.credit - o.needed_before)) as paid_amount) x;

create or replace function public.pg_has_warden(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.membership_properties mp
    join public.memberships m on m.id = mp.membership_id and m.status = 'active' and m.role = 'warden'
    where mp.property_id = p_property_id);
$$;
revoke all on function public.pg_has_warden(uuid) from public, anon;
grant execute on function public.pg_has_warden(uuid) to authenticated;

-- The one place that says how a bill stands: total = paid + waiting + due.
create view public.bill_status with (security_invoker = true) as
select b.id as invoice_id, b.org_id, b.property_id, b.tenancy_id, b.kind, b.period_from, b.period_to, b.due_date,
  b.created_at, b.total, b.paid_amount as paid, b.outstanding as left_to_pay,
  r.id as request_id, r.version, r.sent_at, x.cash, r.cash_by, r.cash_at, r.cash_confirmed_at, r.claimed_at, r.disputed_at,
  coalesce(r.screenshots, 0) as screenshots, r.asked_at, r.asked_reason,
  r.flagged_at, r.flag_reason, r.flag_note, r.reply_note, r.reply_closed, r.replied_by, r.replied_at,
  -- What the screenshots should show together.
  greatest(b.outstanding - x.cash, 0::bigint) as rest,
  -- The month it belongs to.
  date_trunc('month', coalesce(b.period_from, b.due_date)::timestamp)::date as month,
  y.complete, z.waiting, b.outstanding - z.waiting as due,
  case
    when not y.sent then case when b.outstanding = 0 then 'paid' when b.paid_amount > 0 then 'part_paid' else 'not_paid' end
    when r.flagged_at is not null or r.disputed_at is not null then 'flagged'
    when y.complete then 'waiting'
    when r.asked_at is not null then 'screenshot_needed'
    else 'part_cash' end as state,
  -- The owner has something to do. A flag waits for the warden; part cash and a new screenshot for the tenant.
  y.sent and case
    when r.flagged_at is not null then r.replied_at is not null or not public.pg_has_warden(b.property_id)
    when r.disputed_at is not null then true
    else y.complete end as owner_turn
from public.invoice_balances b
left join public.rent_requests r on r.invoice_id = b.id and r.status = 'open' and r.org_id = b.org_id
cross join lateral (select coalesce(r.cash_amount, 0::bigint) as cash) x
cross join lateral (select
  coalesce(x.cash > 0 or r.screenshots > 0 or r.claimed_at is not null or r.flagged_at is not null, false) as sent,
  coalesce((r.screenshots > 0 and r.asked_at is null) or r.claimed_at is not null
    or (x.cash > 0 and x.cash >= b.outstanding), false) as complete) y
cross join lateral (select case when y.complete then b.outstanding else least(x.cash, b.outstanding) end as waiting) z;
revoke all on public.bill_status from public, anon, authenticated;
grant select on public.bill_status to authenticated;

-- 4. Shared steps (not callable from outside) ----------------------------------------------------------

-- One step at a time for each resident, so two taps can't both count.
create function public.lock_bill(p_invoice_id uuid)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice_id;
  if i.id is null then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  perform 1 from public.tenancies where id = i.tenancy_id and status <> 'cancelled' for no key update;
  if not found then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  return i;
end;
$$;

create function public.bill_now(p_invoice_id uuid)
returns public.bill_status
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b public.bill_status;
begin
  select * into b from public.bill_status s
  where s.tenancy_id = (select i.tenancy_id from public.invoices i where i.id = p_invoice_id) and s.invoice_id = p_invoice_id;
  return b;
end;
$$;

create function public.open_rent_request(i public.invoices)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select r.id into v_id from public.rent_requests r where r.invoice_id = i.id and r.status = 'open';
  if v_id is null then
    insert into public.rent_requests (org_id, property_id, tenancy_id, invoice_id)
    values (i.org_id, i.property_id, i.tenancy_id, i.id) returning id into v_id;
  end if;
  return v_id;
end;
$$;

create function public.note_bill(p_invoice_id uuid, p_request_id uuid, p_kind text, p_role text,
  p_amount bigint default null, p_note text default null, p_details jsonb default '{}'::jsonb)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.bill_events (org_id, property_id, tenancy_id, invoice_id, request_id, kind, role, by_user, amount, note, details)
  select i.org_id, i.property_id, i.tenancy_id, i.id, p_request_id, p_kind, p_role,
         case when p_role <> 'tenant' then auth.uid() end, p_amount, p_note, p_details
  from public.invoices i where i.id = p_invoice_id
  returning id;
$$;

-- After every step on an open request.
create function public.rent_request_changed(p_request_id uuid, p_role text)
returns public.bill_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rent_requests;
  b public.bill_status;
  v_last text;
begin
  update public.rent_requests set version = version + 1 where id = p_request_id returning * into r;
  b := public.bill_now(r.invoice_id);
  if b.state in ('paid', 'part_paid', 'not_paid') then
    -- Nothing is left in it.
    update public.rent_requests set status = 'closed', decided_at = now(), decided_by = auth.uid() where id = r.id;
    perform public.note_bill(r.invoice_id, r.id, 'closed', p_role);
    return public.bill_now(r.invoice_id);
  end if;
  if b.complete and r.sent_at is null then
    update public.rent_requests set sent_at = now() where id = r.id;
  end if;
  -- "Ready to check", once each time it becomes ready. With a warden, cash only the tenant speaks of
  -- goes to the warden first.
  if b.state = 'waiting' and not (b.cash = 0 and b.screenshots = 0 and public.pg_has_warden(r.property_id)) then
    select e.kind into v_last from public.bill_events e
    where e.request_id = r.id and e.kind in ('to_owner', 'asked_again', 'flagged', 'cash_disputed', 'cash_removed', 'cash_changed')
    order by e.created_at desc, e.id desc limit 1;
    if v_last is distinct from 'to_owner' then
      perform public.note_bill(r.invoice_id, r.id, 'to_owner', p_role, b.left_to_pay);
    end if;
  end if;
  return public.bill_now(r.invoice_id);
end;
$$;

-- The owner's open request, seen as it still is; null when it changed since.
create function public.owner_request(p_request_id uuid, p_version integer)
returns public.rent_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rent_requests;
begin
  select * into r from public.rent_requests where id = p_request_id;
  if r.id is null then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(r.org_id);
  perform public.lock_bill(r.invoice_id);
  select * into r from public.rent_requests where id = p_request_id;
  if r.status <> 'open' or r.version is distinct from p_version then
    raise exception 'This payment changed. Check it again.' using errcode = '22023';
  end if;
  return r;
end;
$$;

revoke all on function public.lock_bill(uuid), public.bill_now(uuid), public.open_rent_request(public.invoices),
  public.note_bill(uuid, uuid, text, text, bigint, text, jsonb), public.rent_request_changed(uuid, text),
  public.owner_request(uuid, integer) from public, anon, authenticated;

-- 5. The tenant --------------------------------------------------------------------------------------

-- Their bill, by their private page; never someone else's.
create function public.tenant_bill(p_token text, p_invoice_id uuid)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
  i public.invoices;
begin
  if v.id is null then
    raise exception 'This link no longer works. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  select * into i from public.invoices where id = p_invoice_id and tenancy_id = v.id;
  if i.id is null then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  return public.lock_bill(i.id);
end;
$$;

create function public.assert_can_send(b public.bill_status)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if b.left_to_pay = 0 then
    raise exception 'This bill is already paid' using errcode = '22023';
  elsif b.state = 'flagged' then
    raise exception 'The owner is checking this payment' using errcode = '22023';
  elsif b.state = 'waiting' and b.screenshots > 0 then
    raise exception 'You already sent this. The owner will check it soon.' using errcode = '22023';
  end if;
end;
$$;

-- A place for one screenshot. The file goes straight to private storage.
create function public.tenant_proof_slot(p_token text, p_invoice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices := public.tenant_bill(p_token, p_invoice_id);
  b public.bill_status := public.bill_now(i.id);
  v_id uuid := public.uuid_v7();
  v_path text := 'org/' || i.org_id || '/proofs/' || v_id;
begin
  perform public.assert_can_send(b);
  if b.state = 'waiting' and b.cash > 0 then
    raise exception 'Your PG recorded this in cash. If that is wrong, tap "This cash amount is wrong".' using errcode = '22023';
  end if;
  if (select count(*) from public.rent_proofs p where p.invoice_id = i.id and p.created_at > now() - interval '1 day') >= 10 then
    raise exception 'Too many tries. Please try again tomorrow, or talk to your PG.' using errcode = '22023';
  end if;
  insert into public.rent_proofs (id, org_id, tenancy_id, invoice_id, storage_path)
  values (v_id, i.org_id, i.tenancy_id, i.id, v_path);
  return jsonb_build_object('proof_id', v_id, 'path', v_path);
end;
$$;

-- One or more screenshots, sent together.
create function public.tenant_send_proof(p_token text, p_proof_ids uuid[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices;
  v_request uuid;
  v_ids uuid[] := array(select distinct x from unnest(p_proof_ids) x);
  n integer := cardinality(v_ids);
begin
  if n not between 1 and 3 then
    raise exception 'Attach the screenshot of your payment' using errcode = '22023';
  end if;
  i := public.tenant_bill(p_token, (select x.invoice_id from public.rent_proofs x where x.id = v_ids[1]));
  if (select count(*) from public.rent_proofs x where x.id = any (v_ids) and x.invoice_id = i.id) <> n then
    raise exception 'Upload not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.rent_proofs x where x.id = any (v_ids) and x.status <> 'uploaded') then
    return (public.bill_now(i.id)).state;   -- the same tap again
  end if;
  if exists (
    select 1 from public.rent_proofs x where x.id = any (v_ids) and (x.status <> 'awaiting_file' or not exists (
      select 1 from storage.objects o where o.bucket_id = 'proofs' and o.name = x.storage_path))) then
    raise exception 'The screenshot did not arrive. Please try again.' using errcode = '22023';
  end if;
  perform public.assert_can_send(public.bill_now(i.id));
  v_request := public.open_rent_request(i);
  update public.rent_proofs set status = 'uploaded', uploaded_at = now(), request_id = v_request where id = any (v_ids);
  update public.rent_requests set screenshots = screenshots + n, claimed_at = null, asked_at = null, asked_reason = null
  where id = v_request;
  perform public.note_bill(i.id, v_request, 'screenshot_sent', 'tenant', null, null, jsonb_build_object('count', n));
  perform public.write_audit(i.org_id, 'rent_proof.sent', 'rent_requests', v_request);
  return (public.rent_request_changed(v_request, 'tenant')).state;
end;
$$;

-- "Paid with cash": no amount from the tenant. Confirms the warden's entry when there is one.
create function public.tenant_paid_cash(p_token text, p_invoice_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices := public.tenant_bill(p_token, p_invoice_id);
  b public.bill_status := public.bill_now(i.id);
  v_request uuid;
begin
  if b.claimed_at is not null or b.cash_confirmed_at is not null then
    return b.state;
  end if;
  perform public.assert_can_send(b);
  if b.cash > 0 and b.cash < b.left_to_pay then
    raise exception 'Only part of this bill was recorded in cash. Pay the rest and send the screenshot, or tap "This cash amount is wrong".'
      using errcode = '22023';
  end if;
  v_request := public.open_rent_request(i);
  if b.cash > 0 then
    update public.rent_requests set cash_confirmed_at = now() where id = v_request;
    perform public.note_bill(i.id, v_request, 'cash_confirmed', 'tenant', b.cash);
  else
    update public.rent_requests set claimed_at = now(), asked_at = null, asked_reason = null where id = v_request;
    perform public.note_bill(i.id, v_request, 'cash_claimed', 'tenant', b.left_to_pay);
  end if;
  return (public.rent_request_changed(v_request, 'tenant')).state;
end;
$$;

create function public.tenant_cash_wrong(p_token text, p_invoice_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices := public.tenant_bill(p_token, p_invoice_id);
  b public.bill_status := public.bill_now(i.id);
begin
  if b.disputed_at is not null then
    return b.state;
  end if;
  if b.cash = 0 then
    raise exception 'No cash is recorded on this bill' using errcode = '22023';
  end if;
  update public.rent_requests set disputed_at = now(), cash_confirmed_at = null where id = b.request_id;
  perform public.note_bill(i.id, b.request_id, 'cash_disputed', 'tenant', b.cash);
  return (public.rent_request_changed(b.request_id, 'tenant')).state;
end;
$$;

-- 6. The warden --------------------------------------------------------------------------------------

create function public.warden_bill(p_invoice_id uuid)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice_id;
  if i.id is null or i.property_id not in (select public.auth_property_ids(i.org_id)) then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  if public.auth_is_owner(i.org_id) then
    raise exception 'Owners use "I received cash" on the resident''s page' using errcode = '22023';
  end if;
  return public.lock_bill(i.id);
end;
$$;

-- The cash on a request, set to this amount. True when it changed.
create function public.set_request_cash(b public.bill_status, p_request_id uuid, p_amount bigint, p_on date)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(p_amount, 0) = b.cash then
    return false;
  end if;
  if p_amount < 0 or p_amount % 100 <> 0 then
    raise exception 'Enter the cash in whole rupees' using errcode = '22023';
  end if;
  if p_amount > b.left_to_pay then
    raise exception 'Only ₹% is left on this bill', b.left_to_pay / 100 using errcode = '22023';
  end if;
  if p_on is not null and (p_on > public.today_ist() or p_on < public.today_ist() - 60) then
    raise exception 'Pick the day you got the cash' using errcode = '22023';
  end if;
  update public.rent_requests
  set cash_amount = nullif(p_amount, 0),
      cash_by = case when p_amount > 0 then auth.uid() end,
      cash_at = case when p_amount > 0 then
        case when p_on is null or p_on = public.today_ist() then now() else (p_on + time '12:00') at time zone 'Asia/Kolkata' end end,
      cash_confirmed_at = case when p_amount > 0 and p_amount = b.left_to_pay then coalesce(cash_confirmed_at, claimed_at) end,
      -- The warden's entry takes the place of what the tenant said.
      claimed_at = case when p_amount > 0 then null else claimed_at end,
      disputed_at = null,
      -- Cash for what the screenshot was short of: the owner can check it again.
      asked_at = case when screenshots > 0 and p_amount > 0 then null else asked_at end,
      asked_reason = case when screenshots > 0 and p_amount > 0 then null else asked_reason end
  where id = p_request_id;
  perform public.note_bill(b.invoice_id, p_request_id,
    case when p_amount = 0 then 'cash_removed' when b.cash = 0 then 'cash_recorded' else 'cash_changed' end,
    'warden', p_amount, null, jsonb_build_object('was', b.cash));
  return true;
end;
$$;

-- Record cash, correct it, or remove it (0), until the owner approves. p_was: what they saw.
create function public.warden_record_cash(p_invoice_id uuid, p_amount bigint, p_was bigint default 0, p_on date default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices := public.warden_bill(p_invoice_id);
  b public.bill_status := public.bill_now(i.id);
  v_request uuid;
begin
  if p_amount is null then
    raise exception 'Enter the cash you got' using errcode = '22023';
  end if;
  if b.cash = p_amount then
    return b.state;   -- the same tap again
  end if;
  if b.cash <> coalesce(p_was, 0) then
    raise exception 'This cash entry changed. Check it again.' using errcode = '22023';
  end if;
  if b.left_to_pay = 0 then
    raise exception 'This bill is already paid' using errcode = '22023';
  end if;
  v_request := public.open_rent_request(i);
  if public.set_request_cash(b, v_request, p_amount, p_on) then
    perform public.write_audit(i.org_id, 'payment.cash_recorded', 'rent_requests', v_request);
  end if;
  return (public.rent_request_changed(v_request, 'warden')).state;
end;
$$;

-- What happened, for the owner. p_cash: all the cash taken for this bill, if it changed.
create function public.warden_reply(p_request_id uuid, p_note text, p_closed boolean, p_cash bigint default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rent_requests;
  b public.bill_status;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into r from public.rent_requests where id = p_request_id;
  perform public.warden_bill(r.invoice_id);
  b := public.bill_now(r.invoice_id);
  if b.request_id is distinct from p_request_id or b.flagged_at is null then
    raise exception 'The owner already dealt with this' using errcode = '22023';
  end if;
  if b.replied_at is not null and b.reply_note = left(v_note, 500) and b.cash = coalesce(p_cash, b.cash) then
    return b.state;
  end if;
  if v_note is null then
    raise exception 'Write what happened' using errcode = '22023';
  end if;
  if p_closed is null then
    raise exception 'Choose Closed or Not yet' using errcode = '22023';
  end if;
  if p_cash is not null then
    perform public.set_request_cash(b, r.id, p_cash, null);
  end if;
  update public.rent_requests
  set reply_note = left(v_note, 500), reply_closed = p_closed, replied_by = auth.uid(), replied_at = now(), disputed_at = null
  where id = r.id;
  perform public.note_bill(r.invoice_id, r.id, 'replied', 'warden', p_cash, left(v_note, 500), jsonb_build_object('closed', p_closed));
  perform public.write_audit(r.org_id, 'payment.flag_replied', 'rent_requests', r.id);
  -- Also when nothing was left in it: the owner still reads the reply.
  update public.rent_requests set version = version + 1 where id = r.id;
  return (public.bill_now(r.invoice_id)).state;
end;
$$;

-- 7. The owner ---------------------------------------------------------------------------------------

-- p_left: what the owner saw was left to pay.
create function public.approve_rent(p_request_id uuid, p_version integer, p_left bigint, p_cash_only boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rent_requests;
  b public.bill_status;
  v_cash bigint;
  v_rest bigint;
  v_pay uuid;
  v_first uuid;
begin
  select * into r from public.rent_requests where id = p_request_id;
  if r.id is null then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(r.org_id);
  perform public.lock_bill(r.invoice_id);
  select * into r from public.rent_requests where id = p_request_id;
  if r.status = 'approved' then   -- the second tap
    return jsonb_build_object('status', 'approved',
      'payment_id', (select p.id from public.payments p where p.request_id = r.id order by p.created_at, p.id limit 1));
  end if;
  b := public.bill_now(r.invoice_id);
  if r.status = 'closed' or r.version is distinct from p_version or b.left_to_pay is distinct from p_left then
    raise exception 'This payment changed. Check it again.' using errcode = '22023';
  end if;
  if r.disputed_at is not null and public.pg_has_warden(r.property_id) then
    raise exception 'The resident says the cash amount is wrong. Flag it and wait for your warden''s reply.' using errcode = '22023';
  end if;
  v_cash := b.cash;
  v_rest := case when p_cash_only then 0 else b.rest end;
  if p_cash_only and v_cash = 0 then
    raise exception 'No cash is recorded on this bill' using errcode = '22023';
  end if;
  if v_rest > 0 and r.screenshots = 0 and r.claimed_at is null then
    raise exception 'The rest has no screenshot yet. You can approve the cash alone.' using errcode = '22023';
  end if;

  if v_cash > 0 then
    insert into public.payments (org_id, property_id, tenancy_id, invoice_id, request_id, amount, method, paid_on, status,
                                 recorded_by, recorded_role, sent_at, decided_by, decided_at)
    values (r.org_id, r.property_id, r.tenancy_id, r.invoice_id, r.id, v_cash, 'cash',
            (r.cash_at at time zone 'Asia/Kolkata')::date, 'confirmed', r.cash_by, 'warden',
            coalesce(r.sent_at, r.cash_at), auth.uid(), now())
    returning id into v_first;
    perform public.write_audit(r.org_id, 'payment.confirmed', 'payments', v_first, jsonb_build_object('method', 'cash'));
  end if;
  if v_rest > 0 then
    -- "upi" in this table means online.
    insert into public.payments (org_id, property_id, tenancy_id, invoice_id, request_id, amount, method, paid_on, status,
                                 recorded_role, sent_at, decided_by, decided_at)
    values (r.org_id, r.property_id, r.tenancy_id, r.invoice_id, r.id, v_rest,
            case when r.screenshots > 0 then 'upi' else 'cash' end::public.payment_method,
            (coalesce(r.sent_at, now()) at time zone 'Asia/Kolkata')::date, 'confirmed', 'tenant',
            coalesce(r.sent_at, now()), auth.uid(), now())
    returning id into v_pay;
    perform public.write_audit(r.org_id, 'payment.confirmed', 'payments', v_pay,
      jsonb_build_object('method', case when r.screenshots > 0 then 'online' else 'cash' end));
  end if;
  update public.rent_requests
  set status = case when v_cash + v_rest > 0 then 'approved' else 'closed' end, decided_by = auth.uid(), decided_at = now()
  where id = r.id;
  b := public.bill_now(r.invoice_id);
  perform public.note_bill(r.invoice_id, r.id,
    case when v_cash + v_rest = 0 then 'closed' when b.left_to_pay = 0 then 'approved' else 'cash_approved' end,
    'owner', v_cash + v_rest, null, jsonb_build_object('left', b.left_to_pay));
  return jsonb_build_object('status', 'approved', 'payment_id', coalesce(v_first, v_pay));
end;
$$;

create function public.flag_rent(p_request_id uuid, p_version integer, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rent_requests := public.owner_request(p_request_id, p_version);
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
begin
  if p_reason is null or p_reason not in ('short', 'not_found', 'unclear', 'cash_wrong', 'other') then
    raise exception 'Pick a reason' using errcode = '22023';
  end if;
  if p_reason = 'other' and v_note is null then
    raise exception 'Write what is wrong' using errcode = '22023';
  end if;
  update public.rent_requests
  set flag_reason = p_reason, flag_note = v_note, flagged_at = now(), version = version + 1,
      reply_note = null, reply_closed = null, replied_by = null, replied_at = null
  where id = r.id;
  perform public.note_bill(r.invoice_id, r.id, 'flagged', 'owner', null, v_note, jsonb_build_object('reason', p_reason));
  perform public.write_audit(r.org_id, 'payment.flagged', 'rent_requests', r.id);
end;
$$;

create function public.unflag_rent(p_request_id uuid, p_version integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rent_requests := public.owner_request(p_request_id, p_version);
begin
  if r.flagged_at is null then
    raise exception 'It isn''t flagged' using errcode = '22023';
  end if;
  update public.rent_requests
  set flag_reason = null, flag_note = null, flagged_at = null, reply_note = null, reply_closed = null, replied_by = null, replied_at = null
  where id = r.id;
  perform public.note_bill(r.invoice_id, r.id, 'unflagged', 'owner');
  perform public.write_audit(r.org_id, 'payment.unflagged', 'rent_requests', r.id);
  return (public.rent_request_changed(r.id, 'owner')).state;
end;
$$;

-- The tenant is told why, and sends one more. Cash that only the tenant spoke of: the bill is not paid again.
create function public.ask_rent_again(p_request_id uuid, p_version integer, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rent_requests := public.owner_request(p_request_id, p_version);
  b public.bill_status := public.bill_now(r.invoice_id);
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 200);
begin
  if v_reason is null then
    raise exception 'Say why, so they know what to send' using errcode = '22023';
  end if;
  if b.rest = 0 then
    raise exception 'The cash already covers this bill' using errcode = '22023';
  end if;
  update public.rent_requests
  set flag_reason = null, flag_note = null, flagged_at = null, reply_note = null, reply_closed = null, replied_by = null, replied_at = null,
      claimed_at = null, asked_at = now(), asked_reason = v_reason,
      sent_at = case when screenshots > 0 then sent_at end
  where id = r.id;
  perform public.note_bill(r.invoice_id, r.id,
    case when r.screenshots = 0 and b.cash = 0 then 'sent_back' else 'asked_again' end, 'owner', null, v_reason);
  perform public.write_audit(r.org_id, 'payment.asked_again', 'rent_requests', r.id);
  return (public.rent_request_changed(r.id, 'owner')).state;
end;
$$;

-- "I received cash": the owner has the money, so it counts at once. p_left: what they saw was left.
create function public.owner_received_cash(p_invoice_id uuid, p_amount bigint, p_left bigint)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices;
  b public.bill_status;
  v_max bigint;
  v_pay uuid;
begin
  select * into i from public.invoices where id = p_invoice_id;
  if i.id is null then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(i.org_id);
  perform public.lock_bill(i.id);
  b := public.bill_now(i.id);
  if b.left_to_pay is distinct from p_left then
    raise exception 'This bill changed. Check it again.' using errcode = '22023';
  end if;
  v_max := b.left_to_pay - b.cash;
  if v_max <= 0 then
    raise exception 'Your warden already recorded the cash for this bill. Approve it instead.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount % 100 <> 0 then
    raise exception 'Enter the cash in whole rupees' using errcode = '22023';
  end if;
  if p_amount > v_max then
    raise exception 'Only ₹% is left on this bill', v_max / 100 using errcode = '22023';
  end if;
  insert into public.payments (org_id, property_id, tenancy_id, invoice_id, amount, method, paid_on, status,
                               recorded_by, recorded_role, sent_at, decided_by, decided_at)
  values (i.org_id, i.property_id, i.tenancy_id, i.id, p_amount, 'cash', public.today_ist(), 'confirmed',
          auth.uid(), 'owner', now(), auth.uid(), now())
  returning id into v_pay;
  perform public.write_audit(i.org_id, 'payment.confirmed', 'payments', v_pay, jsonb_build_object('method', 'cash'));
  perform public.note_bill(i.id, b.request_id, 'owner_cash', 'owner', p_amount, null,
    jsonb_build_object('left', b.left_to_pay - p_amount, 'payment_id', v_pay));
  if b.request_id is not null then
    -- It is what the tenant spoke of; and with nothing left, screenshots have nothing to show.
    update public.rent_requests set claimed_at = null where id = b.request_id;
    if p_amount = v_max and b.cash = 0 then
      update public.rent_requests set screenshots = 0, disputed_at = null, flag_reason = null, flag_note = null, flagged_at = null,
        reply_note = null, reply_closed = null, replied_by = null, replied_at = null
      where id = b.request_id;
    end if;
    perform public.rent_request_changed(b.request_id, 'owner');
  end if;
  return v_pay;
end;
$$;

-- "Change rent or late fee". The app works out the days (packages/core); p_bills has the new rent lines.
create function public.change_bill(
  p_tenancy_id uuid,
  p_invoice_id uuid,            -- the bill they were looking at; its total must still be p_seen_total
  p_seen_total bigint,
  p_remove_late_fee boolean,
  p_rent bigint default null,   -- the new monthly rent; null: no change
  p_from date default null,     -- "onwards": from this day; null: only the bills in p_bills
  p_bills jsonb default '[]'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  i public.invoices;
  b public.bill_status;
  x jsonb;
  l jsonb;
  t public.tenancy_terms;
  v_was bigint;
  v_now bigint;
  v_done boolean := false;
  v_changed uuid[] := '{}';
  v_old jsonb := '{}'::jsonb;
  v_id uuid;
begin
  perform 1 from public.tenancies where id = v.id for no key update;
  if p_invoice_id is not null then
    b := public.bill_now(p_invoice_id);
    if b.invoice_id is null or b.tenancy_id <> v.id then
      raise exception 'Bill not found' using errcode = 'P0002';
    end if;
    if b.total is distinct from p_seen_total then
      raise exception 'This bill changed. Check it again.' using errcode = '22023';
    end if;
  end if;
  if p_bills is null or jsonb_typeof(p_bills) <> 'array' or jsonb_array_length(p_bills) > 24 then
    raise exception 'Too many bills' using errcode = '22023';
  end if;

  if p_remove_late_fee then
    if p_invoice_id is null then
      raise exception 'Bill not found' using errcode = 'P0002';
    end if;
    v_old := v_old || jsonb_build_object(p_invoice_id, b.total);
    insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, cancels_line_id, created_by)
    select f.org_id, f.invoice_id, f.tenancy_id, 'credit', 'Late fee removed', -f.amount, f.id, auth.uid()
    from public.invoice_lines f
    where f.invoice_id = p_invoice_id and f.kind = 'late_fee'
      and not exists (select 1 from public.invoice_lines c where c.cancels_line_id = f.id);
    if found then
      v_changed := v_changed || p_invoice_id;
      v_done := true;
    end if;
  end if;

  if p_rent is not null then
    perform public.assert_rent(p_rent, '[]'::jsonb);
    for x in select * from jsonb_array_elements(p_bills) loop
      select * into i from public.invoices where id = (x ->> 'invoice_id')::uuid and tenancy_id = v.id and kind = 'rent';
      if i.id is null then
        raise exception 'Bill not found' using errcode = 'P0002';
      end if;
      select coalesce(sum(g.amount), 0) into v_was from public.invoice_lines g where g.invoice_id = i.id;
      if (public.bill_now(i.id)).left_to_pay = 0 then
        raise exception 'This month is already paid. The new rent starts next month.' using errcode = '22023';
      end if;
      if not v_old ? i.id::text then
        v_old := v_old || jsonb_build_object(i.id, v_was);
      end if;
      insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, cancels_line_id, created_by)
      select f.org_id, f.invoice_id, f.tenancy_id, 'credit', 'Rent changed', f.from_date, f.to_date, -f.amount, f.id, auth.uid()
      from public.invoice_lines f
      where f.invoice_id = i.id and f.kind = 'rent' and not exists (select 1 from public.invoice_lines c where c.cancels_line_id = f.id);
      for l in select * from jsonb_array_elements(x -> 'lines') loop
        if (l ->> 'from')::date < i.period_from or (l ->> 'to')::date > i.period_to then
          raise exception 'A line falls outside the bill''s period' using errcode = '22023';
        end if;
        perform public.assert_whole_rupees((l ->> 'amount')::bigint, 'each amount');
        insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, created_by)
        values (v.org_id, i.id, v.id, 'rent', l ->> 'description', (l ->> 'from')::date, (l ->> 'to')::date, (l ->> 'amount')::bigint, auth.uid());
      end loop;
      if not i.id = any (v_changed) then
        v_changed := v_changed || i.id;
      end if;
      v_done := true;
    end loop;

    if p_from is not null then
      if p_from < v.join_date or (v.move_out_date is not null and p_from > v.move_out_date) then
        raise exception 'The new rent starts outside their stay' using errcode = '22023';
      end if;
      select * into t from public.tenancy_terms where tenancy_id = v.id and effective_from <= p_from order by effective_from desc limit 1;
      -- "Onwards": changes planned for later give way.
      delete from public.tenancy_terms where tenancy_id = v.id and effective_from >= p_from;
      insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by)
      values (v.org_id, v.id, p_from, p_rent, coalesce(t.add_ons, '[]'::jsonb), auth.uid());
      perform public.write_audit(v.org_id, 'tenancy.rent_changed', 'tenancies', v.id,
        jsonb_build_object('was', t.monthly_rent, 'now', p_rent, 'from', p_from));
      v_done := true;
    end if;
  end if;
  if not v_done then
    raise exception 'Nothing to change' using errcode = '22023';
  end if;

  foreach v_id in array v_changed loop
    select coalesce(sum(g.amount), 0) into v_now from public.invoice_lines g where g.invoice_id = v_id;
    if v_now < (select coalesce(sum(p.amount), 0) from public.payments p where p.invoice_id = v_id and p.status = 'confirmed') then
      raise exception 'The bill can''t go below what is already approved' using errcode = '22023';
    end if;
    b := public.bill_now(v_id);
    -- One message for the bill they were looking at, not one for each.
    perform public.note_bill(v_id, b.request_id, 'bill_changed', 'owner', v_now, null, jsonb_build_object(
      'was', v_old -> v_id::text, 'rent', p_rent, 'onwards', p_from is not null, 'late_fee_removed', coalesce(p_remove_late_fee, false),
      'quiet', v_id is distinct from coalesce(p_invoice_id, v_changed[1])));
    perform public.write_audit(v.org_id, 'invoice.changed', 'invoices', v_id, jsonb_build_object('was', v_old -> v_id::text, 'now', v_now));
    if b.request_id is not null then
      perform public.rent_request_changed(b.request_id, 'owner');
    end if;
  end loop;
  if v_changed = '{}' then
    -- Rent from a later month: no bill to update yet.
    insert into public.bill_events (org_id, property_id, tenancy_id, kind, role, by_user, amount, details)
    values (v.org_id, v.property_id, v.id, 'bill_changed', 'owner', auth.uid(), p_rent,
      jsonb_build_object('was', t.monthly_rent, 'rent', p_rent, 'onwards', true, 'from', p_from, 'quiet', true));
  end if;
end;
$$;

-- 8. Undoing, receipts, leaving -------------------------------------------------------------------------

-- As before, and: the parts of one payment are undone together.
create or replace function public.decide_payment(p_payment_id uuid, p_confirm boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payments;
  x public.payments;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v from public.payments where id = p_payment_id;
  if v.id is null then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v.org_id);
  perform 1 from public.tenancies where id = v.tenancy_id for no key update;
  select * into v from public.payments where id = p_payment_id for update;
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
    if v.method = 'deposit' then
      raise exception 'Money taken from the deposit at move-out can''t be undone' using errcode = '22023';
    end if;
    if v_reason is null then
      raise exception 'Say why it isn''t accepted' using errcode = '22023';
    end if;
    for x in
      select * from public.payments p
      where (p.id = v.id or p.request_id = v.request_id) and p.status <> 'rejected' for update
    loop
      update public.payments
         set status = 'rejected', decided_by = auth.uid(), decided_at = now(), reject_reason = left(v_reason, 200)
       where id = x.id;
      perform public.write_audit(x.org_id, 'payment.rejected', 'payments', x.id, jsonb_build_object('was', x.status));
    end loop;
    if v.invoice_id is not null then
      perform public.note_bill(v.invoice_id, v.request_id, 'undone', 'owner',
        (select sum(p.amount)::bigint from public.payments p where p.id = v.id or p.request_id = v.request_id), left(v_reason, 200));
    end if;
  end if;
end;
$$;

-- One receipt for one approval, also when it was part cash and part online.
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
  if exists (select 1 from public.receipts r join public.payments p on p.id = r.payment_id
             where p.id = new.id or p.request_id = new.request_id) then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('receipts:' || new.property_id::text, 0));
  select coalesce(max(number), 0) + 1 into v_no from public.receipts where property_id = new.property_id;
  insert into public.receipts (org_id, property_id, payment_id, number)
  values (new.org_id, new.property_id, new.id, v_no);
  return null;
end;
$$;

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
  select x.* into r from public.receipts x join public.payments y on y.id = x.payment_id
  where y.id = p.id or y.request_id = p.request_id limit 1;
  if r.id is null then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'number', r.number,
      'issued_on', (r.issued_at at time zone 'Asia/Kolkata')::date,
      'cancelled', p.status = 'rejected',
      'amount', (select sum(y.amount) from public.payments y where y.id = p.id or y.request_id = p.request_id),
      'parts', (select jsonb_agg(jsonb_build_object('method', y.method, 'amount', y.amount) order by y.created_at, y.id)
                from public.payments y where y.id = p.id or y.request_id = p.request_id),
      'sent_at', coalesce(p.sent_at, p.created_at),
      'approved_at', case when p.status = 'confirmed' then p.decided_at end,
      'bill', (select jsonb_build_object('kind', i.kind, 'period_from', i.period_from, 'due_date', i.due_date)
               from public.invoices i where i.id = p.invoice_id),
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

-- Before a stay is settled or cancelled: nothing may wait. A request with no money in it is closed.
create function public.close_empty_requests(p_tenancy_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select b.request_id, b.invoice_id, b.state, b.cash from public.bill_status b
    where b.tenancy_id = p_tenancy_id and b.request_id is not null
  loop
    if r.state = 'screenshot_needed' and r.cash = 0 then
      update public.rent_requests set status = 'closed', decided_at = now(), decided_by = auth.uid() where id = r.request_id;
      perform public.note_bill(r.invoice_id, r.request_id, 'closed', 'owner');
    else
      raise exception 'Check their waiting payments first' using errcode = '22023';
    end if;
  end loop;
end;
$$;

revoke all on function public.tenant_bill(text, uuid), public.assert_can_send(public.bill_status), public.warden_bill(uuid),
  public.set_request_cash(public.bill_status, uuid, bigint, date), public.close_empty_requests(uuid),
  public.tenant_proof_slot(text, uuid), public.tenant_send_proof(text, uuid[]), public.tenant_paid_cash(text, uuid),
  public.tenant_cash_wrong(text, uuid), public.warden_record_cash(uuid, bigint, bigint, date),
  public.warden_reply(uuid, text, boolean, bigint), public.approve_rent(uuid, integer, bigint, boolean),
  public.flag_rent(uuid, integer, text, text), public.unflag_rent(uuid, integer), public.ask_rent_again(uuid, integer, text),
  public.owner_received_cash(uuid, bigint, bigint), public.change_bill(uuid, uuid, bigint, boolean, bigint, date, jsonb)
  from public, anon, authenticated;
grant execute on function public.tenant_proof_slot(text, uuid), public.tenant_send_proof(text, uuid[]),
  public.tenant_paid_cash(text, uuid), public.tenant_cash_wrong(text, uuid) to anon, authenticated;
grant execute on function public.warden_record_cash(uuid, bigint, bigint, date), public.warden_reply(uuid, text, boolean, bigint),
  public.approve_rent(uuid, integer, bigint, boolean), public.flag_rent(uuid, integer, text, text),
  public.unflag_rent(uuid, integer), public.ask_rent_again(uuid, integer, text), public.owner_received_cash(uuid, bigint, bigint),
  public.change_bill(uuid, uuid, bigint, boolean, bigint, date, jsonb) to authenticated;

-- As before, and nothing may wait for the owner.
CREATE OR REPLACE FUNCTION public.settle_move_out(p_tenancy_id uuid, p_deductions jsonb, p_refund_method text, p_refund_ref text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  d jsonb;
  v_text text;
  v_amount bigint;
  v_invoice uuid;
  v_deductions bigint := 0;
  v_held bigint;
  v_dues bigint;
  v_owed bigint;
  v_from bigint;
  v_refund bigint;
  v_ref text := nullif(upper(btrim(coalesce(p_refund_ref, ''))), '');
  v_method text := coalesce(p_refund_method, 'none');
  v_id uuid;
  v_today date := public.today_ist();
begin
  if v.move_out_date is null then
    raise exception 'Set their leaving date first' using errcode = '22023';
  end if;
  if v.move_out_date > v_today then
    raise exception 'Settle on or after their last day (%)', to_char(v.move_out_date, 'DD Mon') using errcode = '22023';
  end if;
  if exists (select 1 from public.settlements where tenancy_id = v.id) then
    raise exception 'This move-out is already settled' using errcode = '22023';
  end if;
  if exists (select 1 from public.payments where tenancy_id = v.id and status = 'pending') then
    raise exception 'Check their waiting payments first' using errcode = '22023';
  end if;
  perform public.close_empty_requests(v.id);
  if p_deductions is null or jsonb_typeof(p_deductions) <> 'array' or jsonb_array_length(p_deductions) > 10 then
    raise exception 'Up to 10 deductions' using errcode = '22023';
  end if;
  if v_ref is not null and length(v_ref) > 40 then
    raise exception 'The reference is too long' using errcode = '22023';
  end if;

  -- Itemized deductions become one bill due on the last day.
  for d in select * from jsonb_array_elements(p_deductions) loop
    v_text := btrim(coalesce(d ->> 'description', ''));
    v_amount := (d ->> 'amount')::bigint;
    if length(v_text) not between 1 and 120 then
      raise exception 'Say what each deduction is for' using errcode = '22023';
    end if;
    perform public.assert_whole_rupees(v_amount, 'each deduction');
    if v_invoice is null then
      insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
      values (v.org_id, v.property_id, v.id, 'one_off', v.move_out_date, auth.uid())
      returning id into v_invoice;
    end if;
    insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
    values (v.org_id, v_invoice, v.id, 'one_off', v_text, v_amount, auth.uid());
    v_deductions := v_deductions + v_amount;
  end loop;

  -- An unpaid (or part-paid) deposit bill is cancelled, not owed: credit what is outstanding.
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, cancels_line_id, created_by)
  select v.org_id, b.id, v.id, 'credit', 'Deposit not paid, cancelled at move-out', -b.outstanding, l.id, auth.uid()
  from public.invoice_balances b
  join public.invoice_lines l on l.invoice_id = b.id and l.kind = 'deposit'
  where b.tenancy_id = v.id and b.kind = 'deposit' and b.outstanding > 0
    and not exists (select 1 from public.invoice_lines c where c.cancels_line_id = l.id);

  v_held := greatest(public.deposit_held(v.id), 0);
  select coalesce(sum(l.amount), 0) - coalesce((select sum(p.amount) from public.payments p
                                                 where p.tenancy_id = v.id and p.status = 'confirmed'), 0)
    into v_owed
  from public.invoice_lines l where l.tenancy_id = v.id;
  v_owed := greatest(v_owed, 0);
  v_dues := greatest(v_owed - v_deductions, 0);
  v_from := least(v_held, v_owed);
  v_refund := v_held - v_from;

  if v_refund > 0 and v_method not in ('upi', 'cash', 'bank') then
    raise exception 'Say how you are giving back the deposit' using errcode = '22023';
  end if;
  if v_refund = 0 then
    v_method := 'none';
    v_ref := null;
  end if;

  if v_from > 0 then
    insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, note, status,
                                 recorded_by, recorded_role, decided_by, decided_at)
    values (v.org_id, v.property_id, v.id, v_from, 'deposit', v_today, 'From deposit at move-out', 'confirmed',
            auth.uid(), 'owner', auth.uid(), now());
    insert into public.deposit_ledger (org_id, property_id, tenancy_id, kind, amount, note, on_date, created_by)
    values (v.org_id, v.property_id, v.id, 'deduction', v_from, 'Used for dues at move-out', v_today, auth.uid());
  end if;
  if v_refund > 0 then
    insert into public.deposit_ledger (org_id, property_id, tenancy_id, kind, amount, note, on_date, created_by)
    values (v.org_id, v.property_id, v.id, 'refund', v_refund,
            'Given back by ' || v_method || coalesce(' ' || v_ref, ''), v_today, auth.uid());
  end if;

  insert into public.settlements (org_id, property_id, tenancy_id, held, dues, deductions, from_deposit,
                                  refund, still_owed, refund_method, refund_ref, deductions_invoice_id, settled_on, created_by)
  values (v.org_id, v.property_id, v.id, v_held, v_dues, v_owed - v_dues, v_from, v_refund, v_owed - v_from,
          v_method, v_ref, v_invoice, v_today, auth.uid())
  returning id into v_id;
  perform public.write_audit(v.org_id, 'tenancy.settled', 'settlements', v_id);
  return v_id;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.cancel_application(p_tenancy_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
begin
  if not (v.status = 'pending' or (v.status = 'active' and v.join_date > public.today_ist())) then
    raise exception 'Only a booking that hasn''t started can be cancelled' using errcode = '22023';
  end if;
  if exists (select 1 from public.payments where tenancy_id = v.id and status in ('pending', 'confirmed')) then
    raise exception 'They have paid already. Talk to them, then settle it as a move-out.' using errcode = '22023';
  end if;
  perform public.close_empty_requests(v.id);
  -- Nothing is owed for a stay that never started: each bill line is reversed.
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, cancels_line_id, created_by)
  select l.org_id, l.invoice_id, l.tenancy_id, 'credit', 'Booking cancelled', -l.amount, l.id, auth.uid()
  from public.invoice_lines l
  where l.tenancy_id = v.id and l.kind <> 'credit'
    and not exists (select 1 from public.invoice_lines c where c.cancels_line_id = l.id);
  update public.bed_assignments set status = 'cancelled' where tenancy_id = v.id;
  update public.tenancies set status = 'cancelled' where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.application_cancelled', 'tenancies', v.id);
end;
$function$
;
