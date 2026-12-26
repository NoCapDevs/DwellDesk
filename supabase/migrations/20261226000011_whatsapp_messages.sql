-- WhatsApp assistant, task 10: the nine automatic messages (ten templates), and no others.
-- Spec: docs/specs/2026-12-26-wa-task-10-messages/spec.md

-- ---------------------------------------------------------------------------
-- Residents who agreed to messages, by phone on file. Task 11 lets them agree and stop.
-- ---------------------------------------------------------------------------
create table public.wa_residents (
  tenant_id  uuid primary key,
  org_id     uuid not null,
  agreed_at  timestamptz not null default now(),
  stopped_at timestamptz,
  foreign key (org_id, tenant_id) references public.tenants (org_id, id)
);
revoke all on public.wa_residents from anon, authenticated;
alter table public.wa_residents enable row level security;
alter table public.wa_residents force row level security;

-- A message is for a linked owner or warden (identity_id), or for a resident (tenancy_id).
alter table public.wa_messages
  add column tenancy_id uuid references public.tenancies (id),
  drop constraint wa_messages_alert_check,
  add constraint wa_messages_alert_check check ((kind = 'alert') =
    (template is not null and params is not null and (identity_id is not null or tenancy_id is not null))),
  add constraint wa_messages_one_person_check check (identity_id is null or tenancy_id is null),
  drop constraint wa_messages_check3,
  add constraint wa_messages_body_owner_check check (identity_id is not null or tenancy_id is not null or body is null);

-- The codes behind "View" buttons. Only a scrambled copy is kept.
create table public.wa_view_codes (
  code_hash  bytea primary key,
  message_id uuid not null references public.wa_messages (id),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '30 days'
);
create index wa_view_codes_expires_idx on public.wa_view_codes (expires_at);
revoke all on public.wa_view_codes from anon, authenticated;
alter table public.wa_view_codes enable row level security;
alter table public.wa_view_codes force row level security;

create function public.wa_new_code(p_message_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/', '-_');
begin
  insert into public.wa_view_codes (code_hash, message_id) values (extensions.digest(v_code, 'sha256'), p_message_id);
  return v_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- When a complaint was raised or last reopened, and by whom. The 48 hours start there.
-- ---------------------------------------------------------------------------
alter table public.complaints
  add column opened_at timestamptz,
  add column opened_by text check (opened_by in ('tenant', 'warden', 'owner'));
alter table public.complaints disable trigger complaints_touch;
update public.complaints c
set opened_by = coalesce(u.actor_role, c.raised_by_role), opened_at = coalesce(u.created_at, c.created_at)
from public.complaints x
left join lateral (
  select o.actor_role, o.created_at from public.complaint_updates o
  where o.complaint_id = x.id and o.status = 'open' and x.reopened > 0
  order by o.created_at desc limit 1) u on true
where x.id = c.id;
alter table public.complaints enable trigger complaints_touch;
alter table public.complaints alter column opened_at set not null, alter column opened_by set not null;

create function public.complaint_opened()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.opened_at := coalesce(new.opened_at, new.created_at);
    new.opened_by := coalesce(new.opened_by, new.raised_by_role);
  else
    new.opened_at := now();
    new.opened_by := case
      when auth.uid() is null then 'tenant'
      when public.auth_is_owner(new.org_id) then 'owner'
      when new.property_id in (select public.auth_property_ids(new.org_id)) then 'warden'
      else 'tenant' end;
  end if;
  return new;
end;
$$;
create trigger complaints_opened before insert on public.complaints
  for each row execute function public.complaint_opened();
create trigger complaints_reopened before update of status on public.complaints
  for each row when (old.status = 'fixed' and new.status <> 'fixed') execute function public.complaint_opened();

-- One rule for reopening, on the resident's page and on WhatsApp.
create function public.reopen_complaint_for(p_tenancy_id uuid, p_complaint_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.complaints;
  v_note text;
begin
  select * into c from public.complaints where id = p_complaint_id and tenancy_id = p_tenancy_id for update;
  if c.id is null then
    raise exception 'Complaint not found' using errcode = 'P0002';
  end if;
  if c.status <> 'fixed' then
    raise exception 'This complaint is still open' using errcode = '22023';
  end if;
  if c.fixed_at < now() - interval '3 days' then
    raise exception 'It was fixed more than 3 days ago. Please raise a new complaint.' using errcode = '22023';
  end if;
  v_note := public.clean_complaint_note(p_note, 300);
  update public.complaints set status = 'open', fixed_at = null, reopened = reopened + 1 where id = c.id;
  insert into public.complaint_updates (org_id, complaint_id, status, note, actor_role)
  values (c.org_id, c.id, 'open', v_note, 'tenant');
end;
$$;
create or replace function public.tenant_reopen_complaint(p_token text, p_complaint_id uuid, p_note text)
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
  perform public.reopen_complaint_for(v.id, p_complaint_id, p_note);
end;
$$;

-- ---------------------------------------------------------------------------
-- The ten templates. wa_event: null when there is nothing (more) to say. Anything else names the
-- event; a different name is a different event.
-- ---------------------------------------------------------------------------

-- Rent messages are spread over the 3 days before the due date; each resident keeps their day.
create function public.wa_rent_day(p_tenancy_id uuid)
returns integer
language sql
immutable
set search_path = ''
as $$
  select ((hashtext(p_tenancy_id::text) % 3) + 3) % 3;
$$;

create or replace function public.wa_event(p_template text, p_about uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case p_template
    when 'cash_approval' then coalesce((
      select p.id::text from public.payments p
      where p.id = p_about and p.status = 'pending' and p.handover_id is null and p.recorded_role <> 'tenant'), (
      select h.id::text from public.cash_handovers h
      where h.id = p_about and exists (
        select 1 from public.payments p where p.handover_id = h.id and p.status = 'pending')))
    when 'proof_approval' then (
      select p.id::text from public.payments p
      where p.id = p_about and p.status = 'pending' and p.recorded_role = 'tenant')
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
    when 'cash_sent_back' then (
      select p.id::text from public.payments p
      where p.id = p_about and p.status = 'rejected' and p.recorded_role = 'warden' and p.decided_at > now() - interval '3 days')
    when 'payment_sent_back' then (
      select p.id::text from public.payments p
      where p.id = p_about and p.status = 'rejected' and p.recorded_role = 'tenant' and p.decided_at > now() - interval '3 days')
    when 'payment_approved' then (
      select p.id::text from public.payments p join public.receipts r on r.payment_id = p.id
      where p.id = p_about and p.status = 'confirmed' and p.decided_at > now() - interval '3 days')
    when 'complaint_fixed' then (
      select c.id || ':' || extract(epoch from c.fixed_at) from public.complaints c
      where c.id = p_about and c.status = 'fixed' and c.fixed_at > now() - interval '3 days')
    -- Not while a payment that would clear it waits for the owner.
    when 'rent_due' then (
      select b.id::text from public.invoice_balances b join public.tenancies t on t.id = b.tenancy_id
      where b.id = p_about and b.kind = 'rent' and t.status = 'active'
        and (t.move_out_date is null or t.move_out_date >= public.today_ist())
        and public.today_ist() between b.due_date - 3 + public.wa_rent_day(t.id) and b.due_date
        and b.outstanding > 0
        -- Money clears the oldest bills first.
        and (select sum(o.outstanding) from public.invoice_balances o where o.tenancy_id = t.id and o.due_date <= b.due_date)
            > (select coalesce(sum(p.amount), 0) from public.payments p where p.tenancy_id = t.id and p.status = 'pending'))
  end;
$$;

-- What the message says. Read again just before sending.
create function public.wa_params(p_template text, p_about uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_template in ('cash_approval', 'proof_approval', 'cash_sent_back', 'payment_approved', 'payment_sent_back') then coalesce((
      select jsonb_build_object('pg', g.name, 'name', public.wa_resident_name(p.tenancy_id), 'room', public.wa_room_of(p.tenancy_id),
        'amount', p.amount, 'method', p.method, 'upi_ref', p.upi_ref, 'reason', p.reject_reason,
        'by', case when p.recorded_role <> 'tenant' then coalesce((select x.full_name from public.profiles x where x.id = p.recorded_by), 'Your warden') end)
      from public.payments p join public.properties g on g.id = p.property_id where p.id = p_about), (
      select jsonb_build_object('pg', g.name, 'handover', true, 'method', 'cash',
        'by', coalesce((select x.full_name from public.profiles x where x.id = h.handed_by), 'Your warden'),
        'amount', (select coalesce(sum(p.amount), 0) from public.payments p where p.handover_id = h.id and p.status = 'pending'),
        'count', (select count(distinct p.tenancy_id) from public.payments p where p.handover_id = h.id and p.status = 'pending'))
      from public.cash_handovers h join public.properties g on g.id = h.property_id where h.id = p_about))
    when p_template = 'new_tenant' then (
      select jsonb_build_object('pg', g.name, 'name', public.wa_resident_name(r.tenancy_id), 'room', public.wa_room_of(r.tenancy_id),
        'rent', r.offered_rent, 'standard', r.standard_rent, 'date', t.join_date,
        'deposit', (select i.deposit from public.invites i where i.id = r.invite_id))
      from public.rate_decisions r join public.tenancies t on t.id = r.tenancy_id
      join public.properties g on g.id = r.property_id where r.id = p_about)
    when p_template in ('complaint_new', 'complaint_late', 'complaint_fixed') then (
      select jsonb_build_object('pg', g.name, 'name', public.wa_resident_name(c.tenancy_id), 'room', public.wa_room_of(c.tenancy_id),
        'note', c.note)
      from public.complaints c join public.properties g on g.id = c.property_id where c.id = p_about)
    when p_template = 'rent_due' then (
      select jsonb_build_object('pg', g.name, 'name', public.wa_resident_name(b.tenancy_id), 'amount', b.outstanding,
        'month', b.period_from, 'date', b.due_date)
      from public.invoice_balances b join public.properties g on g.id = b.property_id where b.id = p_about)
  end;
$$;

drop function public.wa_queue_alert(uuid, uuid, public.membership_role, text, text, uuid, jsonb, timestamptz, uuid);
-- p_only: this person, and only if they hold that role on WhatsApp.
create function public.wa_queue_alert(
  p_org_id uuid, p_property_id uuid, p_role public.membership_role, p_template text, p_event text,
  p_about uuid, p_raised timestamptz, p_actor uuid, p_only uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.wa_messages as m
    (direction, wa_id, org_id, property_id, identity_id, kind, template, params, send_status, next_try_at,
     dedupe_key, about_id, priority)
  select 'out', i.wa_id, s.org_id, s.property_id, i.id, 'alert', p_template,
         public.wa_params(p_template, p_about), 'queued', now(),
         p_template || ':' || p_event || ':' || i.user_id, p_about,
         case when p_template in ('cash_approval', 'proof_approval', 'new_tenant') then 1 else 2 end
  from public.wa_pg_access a
  join public.wa_identities i on i.user_id = a.user_id
  cross join lateral public.wa_seats(a.user_id) s
  where a.org_id = p_org_id and a.property_id = p_property_id and a.role = p_role
    and s.property_id = a.property_id and s.enabled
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
$$;

-- For the resident, if they agreed before it happened.
create function public.wa_queue_resident(p_tenancy_id uuid, p_template text, p_event text, p_about uuid, p_raised timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.wa_messages as m
    (direction, wa_id, org_id, property_id, tenancy_id, kind, template, params, send_status, next_try_at,
     dedupe_key, about_id, priority)
  select 'out', substr(x.phone, 2), t.org_id, t.property_id, t.id, 'alert', p_template,
         public.wa_params(p_template, p_about), 'queued', now(),
         p_template || ':' || p_event || ':' || t.id, p_about, case when p_template = 'rent_due' then 3 else 2 end
  from public.tenancies t
  join public.tenants x on x.id = t.tenant_id
  join public.wa_residents r on r.tenant_id = x.id and r.stopped_at is null and p_raised >= r.agreed_at
  join public.property_settings s on s.property_id = t.property_id and s.whatsapp_assistant
  where t.id = p_tenancy_id and t.status = 'active'
  on conflict (dedupe_key) do update
    set send_status = 'queued', next_try_at = now(), attempts = 0, first_try_at = null, stuck = false,
        error = null, wa_message_id = null, updated_at = now()
    where m.send_status = 'skipped';
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Queues the message for one event, if there is still something to say and it isn't queued yet.
create or replace function public.wa_alert_for(p_template text, p_about uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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
    when 'cash_approval', 'proof_approval' then
      select p.org_id, p.property_id, p.created_at, p.recorded_by as actor into v from public.payments p where p.id = p_about;
      if not found then
        select h.org_id, h.property_id, h.created_at, h.handed_by as actor into v from public.cash_handovers h where h.id = p_about;
      end if;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about, v.created_at, v.actor, null);
    when 'new_tenant' then
      select * into v from public.rate_decisions where id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'owner', p_template, v_event, p_about, v.created_at, null, null);
    when 'cash_sent_back' then
      select * into v from public.payments where id = p_about;
      n := public.wa_queue_alert(v.org_id, v.property_id, 'warden', p_template, v_event, p_about, v.decided_at, v.decided_by, v.recorded_by);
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
    when 'payment_approved', 'payment_sent_back' then
      select * into v from public.payments where id = p_about;
      n := public.wa_queue_resident(v.tenancy_id, p_template, v_event, p_about, v.decided_at);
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
$$;

create or replace function public.wa_alert_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text;
begin
  -- Each one checks for itself whether it applies.
  foreach t in array case tg_table_name
    when 'payments' then array['cash_approval', 'proof_approval', 'cash_sent_back', 'payment_sent_back', 'payment_approved']
    when 'cash_handovers' then array['cash_approval']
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
$$;
-- After payments_issue_receipt, by name: an approved payment is told once it has its receipt.
drop trigger payments_wa_alert on public.payments;
create trigger payments_wa_alert after insert or update of status on public.payments
  for each row execute function public.wa_alert_trigger();
drop trigger complaints_wa_alert on public.complaints;
create trigger complaints_wa_alert after insert or update of status on public.complaints
  for each row execute function public.wa_alert_trigger();
-- Not one of the nine. Notices show on Home and in the Today answer.
drop trigger tenancies_wa_alert on public.tenancies;

-- Anything to say that has no message yet, and what only time brings: rent and late complaints.
-- One bad record doesn't stop the rest.
create or replace function public.wa_find_missing_alerts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  n integer := 0;
begin
  for v in
    with pgs as (
      select a.property_id, min(greatest(a.created_at, i.alerts_since)) as since
      from public.wa_pg_access a
      join public.wa_identities i on i.user_id = a.user_id and i.wa_id is not null and i.alerts_on
      join public.property_settings s on s.property_id = a.property_id and s.whatsapp_assistant
      group by a.property_id
    ), stays as (
      select t.id, r.agreed_at
      from public.wa_residents r
      join public.tenancies t on t.tenant_id = r.tenant_id and t.status = 'active'
      join public.property_settings s on s.property_id = t.property_id and s.whatsapp_assistant
      where r.stopped_at is null
    ), found as (
      select case when p.recorded_role = 'tenant' then 'proof_approval' else 'cash_approval' end as template, p.id
        from public.payments p join pgs using (property_id)
        where p.status = 'pending' and p.handover_id is null and p.created_at >= pgs.since
      union all
      select 'cash_approval', h.id from public.cash_handovers h join pgs using (property_id)
        where h.created_at >= pgs.since
          and exists (select 1 from public.payments p where p.handover_id = h.id and p.status = 'pending')
      union all
      select 'cash_sent_back', p.id from public.payments p join pgs using (property_id)
        where p.status = 'rejected' and p.recorded_role = 'warden'
          and p.decided_at >= greatest(pgs.since, now() - interval '3 days')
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
      select case when p.status = 'confirmed' then 'payment_approved' else 'payment_sent_back' end, p.id
        from public.payments p join stays on stays.id = p.tenancy_id
        where (p.status = 'confirmed' or (p.status = 'rejected' and p.recorded_role = 'tenant'))
          and p.decided_at >= greatest(stays.agreed_at, now() - interval '3 days')
      union all
      select 'complaint_fixed', c.id from public.complaints c join stays on stays.id = c.tenancy_id
        where c.status = 'fixed' and c.fixed_at >= greatest(stays.agreed_at, now() - interval '3 days')
      union all
      select 'rent_due', i.id from public.invoices i join stays on stays.id = i.tenancy_id
        where i.kind = 'rent' and i.due_date between public.today_ist() and public.today_ist() + 3
    )
    select f.* from found f
    -- Sent already; only a reopened complaint can need a second one.
    where f.template like 'complaint%' or not exists (
      select 1 from public.wa_messages m
      where m.kind = 'alert' and m.about_id = f.id and m.template = f.template and m.send_status not in ('failed', 'skipped'))
  loop
    begin
      n := n + public.wa_alert_for(v.template, v.id);
    exception when others then
      raise warning 'wa missing alert not queued: %', sqlstate;
    end;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sending
-- ---------------------------------------------------------------------------
create or replace function public.wa_tidy_alerts()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.wa_messages m
  set send_status = 'skipped', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear') and m.next_try_at <= now()
    and starts_with(m.dedupe_key, m.template || ':' || public.wa_event(m.template, m.about_id) || ':') is not true;
  -- A resident who stopped, or left: dropped for good.
  update public.wa_messages m
  set send_status = 'failed', error = 'stopped', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear') and m.next_try_at <= now()
    and m.tenancy_id is not null and not exists (
      select 1 from public.tenancies t
      join public.wa_residents r on r.tenant_id = t.tenant_id and r.stopped_at is null
      where t.id = m.tenancy_id and t.status = 'active');
  update public.wa_messages m
  set send_status = 'failed', error = 'no_access', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear') and m.next_try_at <= now()
    and m.identity_id is not null and not exists (
      select 1 from public.wa_identities i cross join lateral public.wa_seats(i.user_id) s
      where i.id = m.identity_id and s.property_id = m.property_id);
  update public.wa_messages m
  set send_status = 'queued', next_try_at = now() + interval '15 minutes', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear') and m.next_try_at <= now()
    and case when m.tenancy_id is not null then not exists (
      select 1 from public.property_settings s where s.property_id = m.property_id and s.whatsapp_assistant)
    else not exists (
      select 1 from public.wa_identities i cross join lateral public.wa_seats(i.user_id) s
      where i.id = m.identity_id and s.property_id = m.property_id
        and i.wa_id is not null and i.alerts_on and s.enabled) end;
end;
$$;

create or replace function public.wa_claim_alerts_if(p_open boolean, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not p_open then
    return '[]'::jsonb;
  end if;
  perform public.wa_tidy_alerts();
  -- Approvals first, rent last, then oldest. A claim whose sender died is free again after 5 minutes.
  with due as (
    select id from public.wa_messages
    where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear') and next_try_at <= now()
    order by priority, created_at, seq limit least(greatest(coalesce(p_limit, 20), 1), 50)
    for update skip locked
  ), claimed as (
    update public.wa_messages m
    set send_status = 'reserved', attempts = least(m.attempts + 1, 30000), next_try_at = now() + interval '5 minutes',
        first_try_at = coalesce(m.first_try_at, now()), updated_at = now(),
        params = coalesce(public.wa_params(m.template, m.about_id), m.params),   -- what is left to pay may have changed
        wa_id = coalesce(   -- so may their phone
          (select i.wa_id from public.wa_identities i where i.id = m.identity_id),
          (select substr(x.phone, 2) from public.tenancies t join public.tenants x on x.id = t.tenant_id where t.id = m.tenancy_id),
          m.wa_id)
    from due where m.id = due.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'attempt', attempts, 'to', wa_id, 'template', template, 'params', params,
    'about', about_id, 'pg_id', property_id,
    -- Two templates have no "View" button.
    'code', case when template not in ('cash_approval', 'complaint_fixed') then public.wa_new_code(id) end)
    order by priority, created_at, seq), '[]'::jsonb)
  into v_out from claimed;
  return v_out;
end;
$$;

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
      'id', m.id, 'template', m.template, 'about_id', m.about_id, 'params', m.params - array['amount', 'pg', 'rent', 'standard', 'deposit', 'upi_ref'],
      'reason', case when m.error = '131026' then 'number' when m.send_status = 'sent' then 'phone' else 'trying' end
    ) order by m.priority, m.created_at)
    from public.wa_identities i
    join public.wa_messages m on m.identity_id = i.id
    cross join lateral public.wa_seats(i.user_id) s
    where i.user_id = auth.uid() and i.wa_id is not null and i.alerts_on
      and s.property_id = p_property_id and s.enabled and m.property_id = s.property_id
      and m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear', 'sent')
      -- Never tried: longer than a night, so the sender itself isn't running.
      and (m.stuck or m.first_try_at < now() - interval '1 hour'
           or (m.first_try_at is null and m.created_at < now() - interval '14 hours'))
      and starts_with(m.dedupe_key, m.template || ':' || public.wa_event(m.template, m.about_id) || ':')
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.wa_purge_old_text()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
begin
  delete from public.wa_view_codes where expires_at < now();
  delete from public.wa_pending_actions where created_at < now() - interval '90 days';
  update public.wa_messages
  set body = null, params = case when params is not null then '{}'::jsonb end
  where created_at < now() - interval '90 days'
    and (body is not null or params <> '{}'::jsonb)
    and (kind <> 'alert' or send_status not in ('queued', 'reserved', 'unclear'));
  get diagnostics n = row_count;
  return n;
end;
$function$;

-- ---------------------------------------------------------------------------
-- "View" buttons
-- ---------------------------------------------------------------------------
-- The private link of a stay, made if there is none. One rule for the three ways to get it.
create function public.stay_token(p_tenancy_id uuid, p_by uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies;
  v_version integer;
  v_token text;
begin
  select * into strict v from public.tenancies where id = p_tenancy_id;
  insert into public.org_secrets (org_id) values (v.org_id) on conflict do nothing;
  select l.version into v_version from public.tenant_links l where l.tenancy_id = v.id and l.revoked_at is null;
  if v_version is not null then
    return public.link_token_for(v.org_id, v.id, v_version);
  end if;
  select coalesce(max(l.version), 0) + 1 into v_version from public.tenant_links l where l.tenancy_id = v.id;
  v_token := public.link_token_for(v.org_id, v.id, v_version);
  insert into public.tenant_links (org_id, tenancy_id, version, token_hash, created_by)
  values (v.org_id, v.id, v_version, extensions.digest(v_token, 'sha256'), p_by);
  perform public.write_audit(v.org_id, 'tenant_link.created', 'tenancies', v.id);
  return v_token;
end;
$$;
create or replace function public.tenant_link_token(p_tenancy_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
begin
  return public.stay_token(v.id, auth.uid());
end;
$$;
create or replace function public.my_stay_token(p_tenancy_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
       select 1 from public.tenancies t join public.tenants x on x.id = t.tenant_id
       where t.id = p_tenancy_id and t.status = 'active' and x.user_id = auth.uid()) then
    raise exception 'Stay not found' using errcode = 'P0002';
  end if;
  return public.stay_token(p_tenancy_id, auth.uid());
end;
$$;

-- What a code opens. A resident's needs no sign-in: it went to the phone on their account.
create function public.wa_open_view(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    return jsonb_build_object('state', 'resident', 'template', v.template, 'about', v.about_id,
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
    'about', case when v.template = 'new_tenant'
      then (select r.tenancy_id from public.rate_decisions r where r.id = v.about_id) else v.about_id end);
end;
$$;

-- ---------------------------------------------------------------------------
-- Answering residents: their two buttons, and otherwise a link to their page once a day.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wa_inbound(p_key text, p_wa_id text, p_message_id text, p_kind text, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_code text;
  v_link public.wa_link_codes;
  v_id   public.wa_identities;
  v_seat record;
  v_pg   uuid;
  v_pgs  integer;
  v_res  record;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_wa_id is null or p_wa_id !~ '^[1-9][0-9]{7,14}$' or coalesce(p_message_id, '') = '' then
    raise exception 'Bad message' using errcode = '22023';
  end if;
  if p_kind not in ('text', 'button', 'other') then
    raise exception 'Bad message kind' using errcode = '22023';
  end if;
  -- One phone's messages one at a time: covers Meta delivering the same message twice at once.
  perform pg_advisory_xact_lock(hashtext('wa_inbound:' || p_wa_id));
  if exists (select 1 from public.wa_messages where wa_message_id = p_message_id) then
    return jsonb_build_object('result', 'duplicate');
  end if;

  -- A link code: "LINK 123456" (or just the six digits).
  v_code := substring(p_body from '^\s*(?:[Ll][Ii][Nn][Kk]\s*)?([0-9]{6})\s*$');
  if p_kind = 'text' and v_code is not null then
    -- Guessing guard: 5 failures an hour per number, 30 an hour in all.
    if (select count(*) from public.wa_messages
        where wa_id = p_wa_id and kind = 'link_failed' and created_at > now() - interval '1 hour') >= 5
       or (select count(*) from public.wa_messages
           where kind = 'link_failed' and created_at > now() - interval '1 hour') >= 30 then
      insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
      return jsonb_build_object('result', 'link_limited');
    end if;

    select * into v_link from public.wa_link_codes
    where code_hash = public.wa_code_hash(v_code) and used_at is null and expires_at > now()
    for update;
    if v_link.user_id is not null then
      select * into v_id from public.wa_identities where wa_id = p_wa_id for update;
      if v_id.user_id <> v_link.user_id then
        if exists (select 1 from public.wa_seats(v_id.user_id)) then
          insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
          return jsonb_build_object('result', 'number_taken');
        end if;
        -- Left behind by someone who no longer has any PG: the sender holds the phone now.
        update public.wa_identities set wa_id = null, linked_at = null, active_property_id = null where id = v_id.id;
      end if;
      perform public.wa_take_owner_seats(v_link.user_id);
    end if;
    select s.* into v_seat from public.wa_seats(v_link.user_id) s
    where s.property_id = v_link.property_id and s.enabled;
    if v_link.user_id is null or v_seat.property_id is null then
      insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, 'link_failed');
      return jsonb_build_object('result', 'link_failed');
    end if;

    -- With several PGs they are asked which one.
    select count(*) into v_pgs from public.wa_seats(v_link.user_id) s where s.enabled;
    insert into public.wa_identities as i (user_id, wa_id, linked_at, active_property_id, consent_at)
    values (v_link.user_id, p_wa_id, now(), case when v_pgs = 1 then v_seat.property_id end, v_link.created_at)
    on conflict (user_id) do update
      set wa_id = excluded.wa_id, linked_at = excluded.linked_at, alerts_on = true,
          active_property_id = excluded.active_property_id, consent_at = excluded.consent_at,
          disconnected_at = null
    returning * into v_id;
    update public.wa_link_codes set used_at = now() where code_hash = v_link.code_hash;
    insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, wa_message_id, kind)
    values ('in', p_wa_id, v_seat.org_id, v_seat.property_id, v_id.id, p_message_id, 'link');
    insert into public.audit_log (org_id, actor_id, action, entity, entity_id, details, channel)
    values (v_seat.org_id, v_id.user_id, 'whatsapp.linked', 'wa_identities', v_id.id,
            jsonb_build_object('role', v_seat.role,
              'seconds', round(extract(epoch from now() - v_link.created_at))::integer), 'whatsapp');
    return jsonb_build_object('result', 'linked', 'pg_name', v_seat.pg_name, 'role', v_seat.role,
                              'property_id', v_seat.property_id, 'pgs', v_pgs);
  end if;

  -- "Yes, fixed" or "Not fixed", from the resident whose complaint it is.
  if p_kind = 'button' and p_body ~ '^(works|notfixed):[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}@[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    select t.id, t.org_id, t.property_id, p.name into v_res
    from public.complaints c
    join public.tenancies t on t.id = c.tenancy_id and t.status <> 'cancelled'
    join public.tenants x on x.id = t.tenant_id and x.phone = '+' || p_wa_id
    join public.properties p on p.id = t.property_id
    join public.property_settings s on s.property_id = p.id and s.whatsapp_assistant
    where c.id = substring(p_body from ':([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})@')::uuid;
    if v_res.id is not null then
      insert into public.wa_messages (direction, wa_id, org_id, property_id, tenancy_id, wa_message_id, kind, body)
      values ('in', p_wa_id, v_res.org_id, v_res.property_id, v_res.id, p_message_id, p_kind, p_body);
      return jsonb_build_object('result', 'resident_button', 'pg_name', v_res.name);
    end if;
  end if;

  select * into v_id from public.wa_identities where wa_id = p_wa_id;
  select count(*) filter (where s.enabled) into v_pgs from public.wa_seats(v_id.user_id) s;

  -- Our own buttons end with the PG they were sent for: "menu:today@<PG>", or "pg:<PG>" to change.
  if p_kind = 'button' then
    v_pg := substring(p_body from '(?:^pg:|@)([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$')::uuid;
  end if;
  if v_pg is not null then
    select s.* into v_seat from public.wa_seats(v_id.user_id) s where s.property_id = v_pg;
    if v_seat.property_id is null and exists (select 1 from public.wa_seats(v_id.user_id)) then
      insert into public.wa_messages (direction, wa_id, identity_id, wa_message_id, kind)
      values ('in', p_wa_id, v_id.id, p_message_id, p_kind);
      return jsonb_build_object('result', 'stale');
    end if;
  else
    -- The PG they are using now; the only one, if that one is gone; otherwise they choose.
    select s.* into v_seat from public.wa_seats(v_id.user_id) s
    where (s.is_current and s.enabled) or v_pgs = 0 or (v_pgs = 1 and s.enabled)
    order by s.enabled desc, s.is_current desc, s.property_id limit 1;
    if v_seat.property_id is null and v_pgs > 1 then
      insert into public.wa_messages (direction, wa_id, identity_id, wa_message_id, kind, body)
      values ('in', p_wa_id, v_id.id, p_message_id, p_kind, left(p_body, 4096));
      return jsonb_build_object('result', 'choose');
    end if;
  end if;

  if v_seat.property_id is not null then
    -- What they type next is about the PG in the newest reply.
    if v_seat.enabled and not v_seat.is_current then
      update public.wa_identities set active_property_id = v_seat.property_id where id = v_id.id;
    end if;
    insert into public.wa_messages (direction, wa_id, org_id, property_id, identity_id, wa_message_id, kind, body)
    values ('in', p_wa_id, v_seat.org_id, v_seat.property_id, v_id.id, p_message_id, p_kind, left(p_body, 4096));
    if v_seat.enabled then
      return jsonb_build_object('result', 'known', 'identity_id', v_id.id, 'role', v_seat.role,
                                'property_id', v_seat.property_id, 'pg_name', v_seat.pg_name, 'pgs', v_pgs);
    end if;
    return jsonb_build_object('result', 'paused', 'pg_name', v_seat.pg_name);
  end if;

  -- A resident who gets our messages. They can't ask questions, so what they typed isn't kept.
  select t.id, t.org_id, t.property_id, p.name into v_res
  from public.tenants x
  join public.wa_residents r on r.tenant_id = x.id and r.stopped_at is null
  join public.tenancies t on t.tenant_id = x.id and t.status = 'active'
  join public.properties p on p.id = t.property_id
  join public.property_settings s on s.property_id = p.id and s.whatsapp_assistant
  where x.phone = '+' || p_wa_id
  order by t.join_date desc, t.id limit 1;
  if v_res.id is not null then
    insert into public.wa_messages (direction, wa_id, org_id, property_id, tenancy_id, wa_message_id, kind)
    values ('in', p_wa_id, v_res.org_id, v_res.property_id, v_res.id, p_message_id, p_kind);
    return jsonb_build_object('result', 'resident', 'pg_name', v_res.name);
  end if;

  -- Unknown (or no longer has a PG): no text kept.
  insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, p_kind);
  return jsonb_build_object('result', 'unknown');
end;
$function$;

CREATE OR REPLACE FUNCTION public.wa_reserve_reply(p_key text, p_message_id uuid, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_in    public.wa_messages;
  v_old   public.wa_messages;
  v_id    public.wa_identities;
  v_seat  record;
  v_msg   uuid;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_body is null or length(p_body) not between 1 and 4096 then
    raise exception 'Bad reply' using errcode = '22023';
  end if;
  select * into v_in from public.wa_messages where id = p_message_id and direction = 'in';
  if v_in.id is null then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('wa_reserve_reply:' || v_in.wa_id));

  select * into v_old from public.wa_messages where dedupe_key = 'reply:' || v_in.id;
  if v_old.send_status = 'reserved' then
    return jsonb_build_object('ok', false, 'reason', 'unsure');
  elsif v_old.send_status <> 'failed' then
    return jsonb_build_object('ok', false, 'reason', 'already_sent');
  end if;

  if not exists (select 1 from public.wa_messages
                 where wa_id = v_in.wa_id and direction = 'in' and created_at > now() - interval '24 hours') then
    return jsonb_build_object('ok', false, 'reason', 'window_closed');
  end if;

  -- A resident: a tap is always answered, anything else at most once a day. The text isn't kept,
  -- because it holds the code for their page.
  if v_in.tenancy_id is not null then
    if v_in.kind <> 'button' and exists (
         select 1 from public.wa_messages r join public.wa_messages i on i.id = r.reply_to
         where r.wa_id = v_in.wa_id and r.direction = 'out' and r.tenancy_id is not null and i.kind <> 'button'
           and i.id <> v_in.id and r.send_status <> 'failed' and r.created_at > now() - interval '24 hours') then
      return jsonb_build_object('ok', false, 'reason', 'daily_limit');
    end if;
    insert into public.wa_messages as m
      (direction, wa_id, org_id, property_id, tenancy_id, kind, reply_to, send_status, dedupe_key)
    values ('out', v_in.wa_id, v_in.org_id, v_in.property_id, v_in.tenancy_id, 'reply', v_in.id, 'reserved', 'reply:' || v_in.id)
    on conflict (dedupe_key) do update set send_status = 'reserved', updated_at = now()
    returning m.id into v_msg;
    return jsonb_build_object('ok', true, 'id', v_msg);
  end if;

  select * into v_id from public.wa_identities where wa_id = v_in.wa_id;
  select s.* into v_seat from public.wa_seats(v_id.user_id) s
  order by coalesce(s.property_id = v_in.property_id, false) desc, s.enabled desc, s.is_current desc, s.property_id
  limit 1;

  if v_seat.property_id is null and exists (
       select 1 from public.wa_messages
       where direction = 'out' and send_status <> 'failed' and wa_id = v_in.wa_id
         and property_id is null and created_at > now() - interval '24 hours') then
    return jsonb_build_object('ok', false, 'reason', 'daily_limit');
  end if;

  insert into public.wa_messages as m
    (direction, wa_id, org_id, property_id, identity_id, kind, body, reply_to, send_status, dedupe_key)
  values ('out', v_in.wa_id, v_seat.org_id, v_seat.property_id,
          case when v_seat.property_id is not null then v_id.id end, 'reply',
          case when v_seat.property_id is not null then p_body end, v_in.id, 'reserved', 'reply:' || v_in.id)
  on conflict (dedupe_key) do update
    set send_status = 'reserved', body = excluded.body, org_id = excluded.org_id, property_id = excluded.property_id,
        identity_id = excluded.identity_id, updated_at = now()
  returning m.id into v_msg;
  return jsonb_build_object('ok', true, 'id', v_msg);
end;
$function$;

create function public.wa_resident_code(p_key text, p_message_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.wa_messages m
                 where m.id = p_message_id and m.direction = 'in' and m.work_status = 'working' and m.tenancy_id is not null) then
    return null;
  end if;
  return public.wa_new_code(p_message_id);
end;
$$;

-- "Yes, fixed" and "Not fixed": thanks | reopened | open | too_late | gone
create function public.wa_resident_tap(p_key text, p_message_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.wa_messages;
  c public.complaints;
  v_out text;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into m from public.wa_messages
  where id = p_message_id and direction = 'in' and kind = 'button' and work_status = 'working' and tenancy_id is not null;
  -- We stopped before replying: this tap already did it.
  if m.id is null or m.outcome ? 'tap' then
    return coalesce(m.outcome ->> 'tap', 'gone');
  end if;
  select * into c from public.complaints
  where id = split_part(split_part(m.body, ':', 2), '@', 1)::uuid and tenancy_id = m.tenancy_id for update;
  if c.id is null then
    v_out := 'gone';
  elsif c.status <> 'fixed' then
    v_out := 'open';
  else
    perform set_config('dwelldesk.channel', 'whatsapp', true);
    if split_part(m.body, ':', 1) = 'works' then
      if not exists (select 1 from public.audit_log l
                     where l.entity_id = c.id and l.action = 'complaint.confirmed' and l.created_at >= c.fixed_at) then
        perform public.write_audit(c.org_id, 'complaint.confirmed', 'complaints', c.id);
      end if;
      v_out := 'thanks';
    elsif c.fixed_at < now() - interval '3 days' then
      v_out := 'too_late';
    else
      perform public.reopen_complaint_for(m.tenancy_id, c.id, 'Not fixed yet');
      v_out := 'reopened';
    end if;
    perform set_config('dwelldesk.channel', '', true);
  end if;
  update public.wa_messages set outcome = outcome || jsonb_build_object('tap', v_out) where id = m.id;
  return v_out;
end;
$$;

-- "Mark fixed" on the message about a new complaint: one tap, with the web's own function.
create function public.wa_fix_complaint(p_key text, p_message_id uuid, p_complaint_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  c public.complaints;
  v_before text;
  v_mine boolean;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null then
    return null;
  end if;
  select * into c from public.complaints where id = p_complaint_id and property_id = v.property_id for update;
  if c.id is null then
    return '{"status":"stale"}'::jsonb;
  end if;
  v_mine := (select m.outcome ? 'fixed' from public.wa_messages m where m.id = p_message_id);
  if c.status <> 'fixed' then
    begin
      v_before := public.wa_act_as(v.user_id);
      perform public.update_complaint(c.id, 'fixed', 'Marked fixed on WhatsApp');
      perform public.wa_act_done(v_before);
    exception when sqlstate '22023' or sqlstate 'P0002' or sqlstate '42501' then
      return jsonb_build_object('status', 'refused', 'reason', sqlerrm);
    end;
    update public.wa_messages set outcome = coalesce(outcome, '{}'::jsonb) || '{"fixed":true}'::jsonb where id = p_message_id;
    c.fixed_at := now();
    v_mine := true;
  end if;
  return jsonb_build_object('status', case when v_mine then 'saved' else 'already_saved' end, 'action', 'complaint_fixed',
    'at', c.fixed_at, 'note', c.note, 'room', public.wa_room_of(c.tenancy_id));
end;
$$;

revoke execute on function public.wa_new_code(uuid) from public, anon, authenticated;
revoke execute on function public.complaint_opened() from public, anon, authenticated;
revoke execute on function public.reopen_complaint_for(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.wa_rent_day(uuid) from public, anon, authenticated;
revoke execute on function public.wa_params(text, uuid) from public, anon, authenticated;
revoke execute on function public.wa_queue_alert(uuid, uuid, public.membership_role, text, text, uuid, timestamptz, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.wa_queue_resident(uuid, text, text, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.stay_token(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.wa_open_view(text) from public;
revoke execute on function public.wa_resident_code(text, uuid) from public;
revoke execute on function public.wa_resident_tap(text, uuid) from public;
revoke execute on function public.wa_fix_complaint(text, uuid, uuid) from public;
grant execute on function public.wa_open_view(text) to anon, authenticated;
grant execute on function public.wa_resident_code(text, uuid) to anon, authenticated;
grant execute on function public.wa_resident_tap(text, uuid) to anon, authenticated;
grant execute on function public.wa_fix_complaint(text, uuid, uuid) to anon, authenticated;
