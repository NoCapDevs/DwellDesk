-- Cash handover report (roadmap 1.13). Spec: docs/specs/2026-12-20-cash-handover/spec.md

create table public.cash_handovers (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  handed_by    uuid not null references auth.users (id),
  handed_on    date not null,
  note         text check (note is null or length(note) <= 200),
  created_at   timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  unique (org_id, id)
);
create index cash_handovers_property_idx on public.cash_handovers (org_id, property_id, created_at desc);

alter table public.payments add column handover_id uuid references public.cash_handovers (id);
create index payments_handover_idx on public.payments (handover_id) where handover_id is not null;

revoke all on public.cash_handovers from anon, authenticated;
grant select on public.cash_handovers to authenticated;   -- insert-only, through record_cash_handover
alter table public.cash_handovers enable row level security;
alter table public.cash_handovers force row level security;
create policy cash_handovers_select on public.cash_handovers for select to authenticated
  using (property_id in (select public.auth_property_ids(org_id)));

-- ---------------------------------------------------------------------------
-- Warden: several cash payments handed over at once. All or nothing.
-- p_items: [{"tenancy_id": uuid, "amount": paise, "paid_on": "YYYY-MM-DD"}]
-- ---------------------------------------------------------------------------
create or replace function public.record_cash_handover(
  p_property_id uuid, p_handed_on date, p_items jsonb, p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop public.properties;
  v_id uuid;
  v_item jsonb;
  v_t public.tenancies;
  v_amount bigint;
  v_paid date;
  v_pay uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_seen uuid[] := '{}';
begin
  select * into v_prop from public.properties where id = p_property_id;
  if v_prop.id is null or v_prop.id not in (select public.auth_property_ids(v_prop.org_id)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  if public.auth_is_owner(v_prop.org_id) then
    raise exception 'Owners record cash on the Rent tab' using errcode = '22023';
  end if;
  if p_handed_on is null or p_handed_on > public.today_ist() or p_handed_on < public.today_ist() - 30 then
    raise exception 'Pick the day you hand it over, within the last 30 days' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one payment' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 40 then
    raise exception 'Hand over at most 40 payments at once' using errcode = '22023';
  end if;
  if v_note is not null and length(v_note) > 200 then
    raise exception 'The note is too long' using errcode = '22023';
  end if;

  insert into public.cash_handovers (org_id, property_id, handed_by, handed_on, note)
  values (v_prop.org_id, v_prop.id, auth.uid(), p_handed_on, v_note)
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_t from public.tenancies
    where id = (v_item ->> 'tenancy_id')::uuid and property_id = v_prop.id and status <> 'cancelled';
    if v_t.id is null then
      raise exception 'Pick a resident on every row' using errcode = '22023';
    end if;
    if v_t.id = any (v_seen) then
      raise exception 'A resident is on two rows; put their cash in one' using errcode = '22023';
    end if;
    v_seen := v_seen || v_t.id;
    v_amount := (v_item ->> 'amount')::bigint;
    if v_amount is null or v_amount <= 0 or v_amount % 100 <> 0 or v_amount > 100000000 then
      raise exception 'Enter each amount in whole rupees' using errcode = '22023';
    end if;
    v_paid := coalesce((v_item ->> 'paid_on')::date, p_handed_on);
    if v_paid > p_handed_on or v_paid < p_handed_on - 60 then
      raise exception 'Each payment must be received on or before the handover day' using errcode = '22023';
    end if;
    insert into public.payments (org_id, property_id, tenancy_id, amount, method, upi_ref, paid_on, note,
                                 status, recorded_by, recorded_role, handover_id)
    values (v_t.org_id, v_t.property_id, v_t.id, v_amount, 'cash', null, v_paid, 'Cash handover',
            'pending', auth.uid(), 'warden', v_id)
    returning id into v_pay;
    perform public.write_audit(v_t.org_id, 'payment.recorded', 'payments', v_pay,
      jsonb_build_object('method', 'cash', 'handover', v_id));
  end loop;

  perform public.write_audit(v_prop.org_id, 'cash_handover.recorded', 'cash_handovers', v_id);
  return v_id;
end;
$$;

-- Owner: confirm every payment still waiting in a handover.
create or replace function public.confirm_cash_handover(p_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.cash_handovers;
  v_pay uuid;
  v_n integer := 0;
begin
  select * into v from public.cash_handovers where id = p_id;
  if v.id is null then
    raise exception 'Handover not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(v.org_id);
  for v_pay in select id from public.payments where handover_id = v.id and status = 'pending'
               order by paid_on, created_at loop
    perform public.decide_payment(v_pay, true);
    v_n := v_n + 1;
  end loop;
  perform public.write_audit(v.org_id, 'cash_handover.confirmed', 'cash_handovers', v.id,
    jsonb_build_object('payments', v_n));
  return v_n;
end;
$$;

revoke execute on function public.record_cash_handover(uuid, date, jsonb, text) from public, anon;
revoke execute on function public.confirm_cash_handover(uuid) from public, anon;
grant execute on function public.record_cash_handover(uuid, date, jsonb, text) to authenticated;
grant execute on function public.confirm_cash_handover(uuid) to authenticated;
