-- Notice and move-out settlement (roadmap 1.17). Spec: docs/specs/2026-12-13-move-out/spec.md

-- Notice: when it was given (counts towards the notice period) and a tenant's request from
-- their link, which the owner confirms (the owner's OK is the step-up until phone OTP exists).
alter table public.tenancies
  add column notice_given_on date,
  add column notice_request_on date,
  add column notice_requested_at timestamptz,
  add constraint tenancies_notice_request_check
    check ((notice_request_on is null) = (notice_requested_at is null));

create table public.settlements (
  id             uuid primary key default public.uuid_v7(),
  org_id         uuid not null,
  property_id    uuid not null,
  tenancy_id     uuid not null unique,
  held           bigint not null check (held >= 0),
  dues           bigint not null check (dues >= 0),
  deductions     bigint not null check (deductions >= 0),
  from_deposit   bigint not null check (from_deposit >= 0),
  refund         bigint not null check (refund >= 0),
  still_owed     bigint not null check (still_owed >= 0),
  refund_method  text not null check (refund_method in ('upi', 'cash', 'bank', 'none')),
  refund_ref     text check (refund_ref is null or length(refund_ref) <= 40),
  deductions_invoice_id uuid,
  settled_on     date not null,
  created_by     uuid not null references auth.users (id),
  created_at     timestamptz not null default now(),
  foreign key (org_id, property_id, tenancy_id) references public.tenancies (org_id, property_id, id),
  foreign key (org_id, deductions_invoice_id) references public.invoices (org_id, id),
  check (from_deposit + refund = held),
  check (from_deposit + still_owed = dues + deductions),
  check ((refund = 0) = (refund_method = 'none'))
);
create index settlements_org_property_idx on public.settlements (org_id, property_id);

revoke all on public.settlements from anon, authenticated;
grant select on public.settlements to authenticated;
alter table public.settlements enable row level security;
alter table public.settlements force row level security;
create policy settlements_select on public.settlements for select to authenticated
  using (public.auth_is_owner(org_id));

-- ---------------------------------------------------------------------------
-- Leaving date (owner). Replaces 1.5's version: records when notice was given, clears a
-- tenant's request, and is locked once the move-out is settled.
-- ---------------------------------------------------------------------------
create or replace function public.set_move_out(p_tenancy_id uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  v_cur public.bed_assignments;
begin
  if exists (select 1 from public.settlements where tenancy_id = v.id) then
    raise exception 'This move-out is already settled' using errcode = '22023';
  end if;
  select * into v_cur from public.bed_assignments
  where tenancy_id = v.id and status <> 'cancelled'
  order by from_date desc limit 1;
  if p_date is not null and p_date < v_cur.from_date then
    raise exception 'The leaving date is before they moved into this bed' using errcode = '22023';
  end if;
  update public.tenancies
     set move_out_date = p_date,
         notice_given_on = case when p_date is null then null
                                else coalesce(notice_given_on,
                                              (notice_requested_at at time zone 'Asia/Kolkata')::date,
                                              public.today_ist()) end,
         notice_request_on = null,
         notice_requested_at = null
   where id = v.id;
  begin
    update public.bed_assignments set to_date = p_date where id = v_cur.id;
  exception when exclusion_violation then
    raise exception 'Someone else is joining this bed; pick a date before they join'
      using errcode = '23P01';
  end;
  perform public.write_audit(v.org_id, 'tenancy.move_out_set', 'tenancies', v.id,
    jsonb_build_object('cleared', p_date is null));
end;
$$;

create or replace function public.dismiss_notice_request(p_tenancy_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
begin
  if v.notice_request_on is null then
    raise exception 'There is no notice to dismiss' using errcode = '22023';
  end if;
  update public.tenancies set notice_request_on = null, notice_requested_at = null where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.notice_dismissed', 'tenancies', v.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Tenant link: give notice (a request the owner confirms) or withdraw it.
-- ---------------------------------------------------------------------------
create or replace function public.tenant_give_notice(p_token text, p_leaving_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
begin
  if v.id is null then
    raise exception 'This link no longer works. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  if v.move_out_date is not null then
    raise exception 'Your leaving date is already set. Talk to your PG to change it.' using errcode = '22023';
  end if;
  if p_leaving_on is null or p_leaving_on < public.today_ist() or p_leaving_on > public.today_ist() + 180 then
    raise exception 'Pick a leaving date in the next 6 months' using errcode = '22023';
  end if;
  update public.tenancies
     set notice_request_on = p_leaving_on,
         notice_requested_at = coalesce(notice_requested_at, now())
   where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.notice_requested', 'tenancies', v.id);
end;
$$;

create or replace function public.tenant_withdraw_notice(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
begin
  if v.id is null then
    raise exception 'This link no longer works. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  if v.notice_request_on is null then
    raise exception 'There is no notice to withdraw' using errcode = '22023';
  end if;
  update public.tenancies set notice_request_on = null, notice_requested_at = null where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.notice_withdrawn', 'tenancies', v.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Settlement (owner): deposit − dues − itemized deductions; refund the rest. All or nothing.
-- p_deductions: [{"description": text, "amount": paise}, ...]
-- ---------------------------------------------------------------------------
create or replace function public.deposit_held(p_tenancy_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case when kind = 'received' then amount else -amount end), 0)::bigint
  from public.deposit_ledger where tenancy_id = p_tenancy_id;
$$;

create or replace function public.settle_move_out(
  p_tenancy_id uuid,
  p_deductions jsonb,
  p_refund_method text,
  p_refund_ref text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

-- Tenant link: notice status and, once settled, how the deposit was used.
create or replace function public.tenant_move_out(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
  s public.settlements;
begin
  if v.id is null then
    return null;
  end if;
  select * into s from public.settlements where tenancy_id = v.id;
  return jsonb_build_object(
    'notice_days', (select notice_days from public.property_settings where property_id = v.property_id),
    'move_out_date', v.move_out_date,
    'request_on', v.notice_request_on,
    'deposit_held', greatest(public.deposit_held(v.id), 0),
    'settlement', case when s.id is null then null else jsonb_build_object(
      'held', s.held, 'dues', s.dues, 'deductions', s.deductions, 'from_deposit', s.from_deposit,
      'refund', s.refund, 'still_owed', s.still_owed, 'refund_method', s.refund_method, 'settled_on', s.settled_on,
      'items', (select coalesce(jsonb_agg(jsonb_build_object('description', l.description, 'amount', l.amount)), '[]'::jsonb)
                from public.invoice_lines l where l.invoice_id = s.deductions_invoice_id)
    ) end
  );
end;
$$;

revoke execute on function public.deposit_held(uuid) from public, anon, authenticated;
revoke execute on function public.dismiss_notice_request(uuid) from public, anon;
revoke execute on function public.settle_move_out(uuid, jsonb, text, text) from public, anon;
revoke execute on function public.tenant_give_notice(text, date) from public;
revoke execute on function public.tenant_withdraw_notice(text) from public;
revoke execute on function public.tenant_move_out(text) from public;
grant execute on function public.dismiss_notice_request(uuid) to authenticated;
grant execute on function public.settle_move_out(uuid, jsonb, text, text) to authenticated;
grant execute on function public.tenant_give_notice(text, date) to anon, authenticated;
grant execute on function public.tenant_withdraw_notice(text) to anon, authenticated;
grant execute on function public.tenant_move_out(text) to anon, authenticated;
