-- WhatsApp task 13: what the load test with 500 PGs showed. Same figures, less work.
-- Spec: docs/specs/2026-12-26-wa-task-13-load-security/spec.md

-- Both views worked out every bill of every PG on each read, on the web too. Now a filter on the account,
-- PG or stay is applied first: it is in every PARTITION BY, which is what lets Postgres do so.
create or replace view public.invoice_balances with (security_invoker = true) as
select o.id, o.org_id, o.property_id, o.tenancy_id, o.kind, o.period_from, o.period_to, o.due_date, o.created_at, o.total,
  x.paid_amount, greatest(o.total, 0::bigint) - x.paid_amount as outstanding
from (
  select t.*,
    coalesce(sum(greatest(t.total, 0::bigint)) over (
      partition by t.org_id, t.property_id, t.tenancy_id order by t.due_date, t.created_at, t.id
      rows between unbounded preceding and 1 preceding), 0)::bigint as billed_before,
    coalesce(sum(-t.total) filter (where t.total < 0) over (partition by t.org_id, t.property_id, t.tenancy_id), 0)::bigint as credit
  from (
    select i.id, i.org_id, i.property_id, i.tenancy_id, i.kind, i.period_from, i.period_to, i.due_date, i.created_at,
      coalesce((select sum(l.amount) from public.invoice_lines l where l.invoice_id = i.id), 0)::bigint as total
    from public.invoices i) t) o
cross join lateral (
  select coalesce(sum(p.amount), 0)::bigint as paid from public.payments p
  where p.tenancy_id = o.tenancy_id and p.status = 'confirmed') p
cross join lateral (
  select greatest(0::bigint, least(greatest(o.total, 0::bigint), p.paid + o.credit - o.billed_before)) as paid_amount) x;

create or replace view public.tenancy_balances with (security_invoker = true) as
select t.id as tenancy_id, t.org_id, t.property_id, b.billed, p.paid,
  greatest(b.billed - p.paid, 0::bigint) as due, greatest(p.paid - b.billed, 0::bigint) as advance, o.oldest_due
from public.tenancies t
cross join lateral (
  select coalesce(sum(l.amount), 0)::bigint as billed from public.invoice_lines l where l.tenancy_id = t.id) b
cross join lateral (
  select coalesce(sum(y.amount), 0)::bigint as paid from public.payments y where y.tenancy_id = t.id and y.status = 'confirmed') p
cross join lateral (
  select min(i.due_date) as oldest_due from public.invoice_balances i where i.tenancy_id = t.id and i.outstanding > 0) o
where t.status <> 'cancelled' and public.auth_is_owner(t.org_id);

-- It worked out the status of every bed in the PG to find one resident's room.
create or replace function public.wa_room_of(p_tenancy_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select r.name
  from public.bed_assignments a
  join public.beds b on b.id = a.bed_id
  join public.rooms r on r.id = b.room_id
  where a.tenancy_id = p_tenancy_id and a.status <> 'cancelled'
    and (a.period @> public.today_ist() or a.from_date > public.today_ist())
  order by a.from_date limit 1;   -- where they are now, or else will be
$$;

-- One bill: say whose it is, so only that person's bills are read. In plpgsql, because that keeps the plan;
-- as SQL functions they were planned again for every message.
CREATE OR REPLACE FUNCTION public.wa_event(p_template text, p_about uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return (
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
      where b.id = p_about and b.tenancy_id = (select i.tenancy_id from public.invoices i where i.id = p_about)
        and b.kind = 'rent' and t.status = 'active'
        and (t.move_out_date is null or t.move_out_date >= public.today_ist())
        and public.today_ist() between b.due_date - 3 + public.wa_rent_day(t.id) and b.due_date
        and b.outstanding > 0
        -- Money clears the oldest bills first.
        and (select sum(o.outstanding) from public.invoice_balances o where o.tenancy_id = t.id and o.due_date <= b.due_date)
            > (select coalesce(sum(p.amount), 0) from public.payments p where p.tenancy_id = t.id and p.status = 'pending'))
  end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.wa_params(p_template text, p_about uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return (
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
      from public.invoice_balances b join public.properties g on g.id = b.property_id
      where b.id = p_about and b.tenancy_id = (select i.tenancy_id from public.invoices i where i.id = p_about))
  end);
end;
$function$;

-- It checked every message in the queue for each ten sent. Now only the next 300, in the order they go, and
-- it returns them: they are the only ones that may be sent. `p_emails`: those going by email, or the rest.
drop function public.wa_tidy_alerts();
CREATE FUNCTION public.wa_tidy_alerts(p_emails boolean)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ids uuid[];
begin
  -- We stopped while emailing, so it may have gone: not emailed again, WhatsApp keeps trying.
  update public.wa_messages m
  set send_status = 'queued', error = 'email_unsure', next_try_at = now() + interval '1 hour', updated_at = now()
  where m.kind = 'alert' and m.send_status = 'emailing' and m.next_try_at <= now();
  -- The mailbox was taken away.
  update public.wa_messages m
  set send_status = 'queued', updated_at = now()
  where m.kind = 'alert' and m.send_status = 'email' and not (select g.email_on from public.wa_settings g);

  v_ids := array(
    select id from public.wa_messages
    where kind = 'alert' and next_try_at <= now()
      and send_status = any (case when p_emails then array['email'] else array['queued', 'reserved', 'unclear'] end)
      -- As the index says it, so that it is used.
      and send_status in ('queued', 'reserved', 'unclear', 'email', 'emailing')
    order by priority, created_at, seq limit 300);

  update public.wa_messages m
  set send_status = 'skipped', updated_at = now()
  where m.id = any (v_ids) and m.send_status in ('queued', 'reserved', 'unclear', 'email') and m.next_try_at <= now()
    and starts_with(m.dedupe_key, m.template || ':' || public.wa_event(m.template, m.about_id) || ':') is not true;
  -- A resident who stopped, or left: dropped for good.
  update public.wa_messages m
  set send_status = 'failed', error = 'stopped', updated_at = now()
  where m.id = any (v_ids) and m.send_status in ('queued', 'reserved', 'unclear', 'email') and m.next_try_at <= now()
    and m.tenancy_id is not null and not exists (
      select 1 from public.tenancies t
      join public.wa_residents r on r.tenant_id = t.tenant_id and r.stopped_at is null
      where t.id = m.tenancy_id and t.status = 'active');
  update public.wa_messages m
  set send_status = 'failed', error = 'no_access', updated_at = now()
  where m.id = any (v_ids) and m.send_status in ('queued', 'reserved', 'unclear', 'email') and m.next_try_at <= now()
    and m.identity_id is not null and not exists (
      select 1 from public.wa_identities i cross join lateral public.wa_seats(i.user_id) s
      where i.id = m.identity_id and s.property_id = m.property_id);
  -- Switched off, or an owner or warden who sent STOP: held.
  update public.wa_messages m
  set send_status = 'queued', next_try_at = now() + interval '15 minutes', updated_at = now()
  where m.id = any (v_ids) and m.send_status in ('queued', 'reserved', 'unclear', 'email') and m.next_try_at <= now()
    and not (public.wa_on(m.property_id, 'messages') and (m.tenancy_id is not null or exists (
      select 1 from public.wa_identities i where i.id = m.identity_id and i.wa_id is not null and i.alerts_on)));
  return v_ids;
end;
$function$;

revoke all on function public.wa_tidy_alerts(boolean) from public, anon, authenticated;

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
      -- Two templates have no "View" button.
      'code', case when v.template not in ('cash_approval', 'complaint_fixed') then public.wa_new_code(v.id) end);
  end loop;
  return v_out;
end;
$function$;

CREATE OR REPLACE FUNCTION public.wa_claim_emails_if(p_open boolean, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v       public.wa_messages;
  v_to    text;
  v_left  integer;
  v_ids   uuid[];
  v_out   jsonb := '[]'::jsonb;
begin
  if not p_open then
    return v_out;
  end if;
  if not pg_try_advisory_xact_lock(hashtext('wa_claim_alerts')) then
    return null;
  end if;
  v_ids := public.wa_tidy_alerts(true);
  select g.emails_a_day - (
    select count(*) from public.wa_messages
    where emailed_at >= (public.today_ist()::timestamp at time zone 'Asia/Kolkata')) into v_left
  from public.wa_settings g;
  if v_left <= 0 then
    update public.wa_messages set next_try_at = public.wa_next_morning(), updated_at = now()
    where kind = 'alert' and send_status = 'email' and next_try_at <= now();
    return v_out;
  end if;
  for v in
    select * from public.wa_messages
    where id = any (v_ids) and send_status = 'email' and next_try_at <= now()
    order by priority, created_at, seq limit least(greatest(coalesce(p_limit, 5), 1), 50, v_left)
    for update skip locked
  loop
    v_to := public.wa_email_of(v.id);
    if v_to is null then
      update public.wa_messages set send_status = 'queued', updated_at = now() where id = v.id;
      continue;
    end if;
    update public.wa_messages
    set send_status = 'emailing', emailed_at = now(), next_try_at = now() + interval '5 minutes', updated_at = now()
    where id = v.id;
    v_out := v_out || jsonb_build_object('id', v.id, 'to', v_to,
      'pg', (select p.name from public.properties p where p.id = v.property_id), 'code', public.wa_new_code(v.id));
  end loop;
  return v_out;
end;
$function$;

CREATE OR REPLACE FUNCTION public.wa_tick_if(p_open boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_url text;
  v_key text;
begin
  -- Whoever is sending tidies too.
  if p_open and pg_try_advisory_xact_lock(hashtext('wa_claim_alerts')) then
    perform public.wa_tidy_alerts(false), public.wa_tidy_alerts(true);
  end if;
  if not exists (
       select 1 from public.wa_messages where work_status in ('waiting', 'working') and next_try_at <= now())
     and not (p_open and exists (
       select 1 from public.wa_messages
       where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear', 'email', 'emailing') and next_try_at <= now()))
     and not exists (select 1 from public.wa_warnings_due()) then
    return 'idle';
  end if;
  select max(decrypted_secret) filter (where name = 'wa_work_url'),
         max(decrypted_secret) filter (where name = 'wa_work_key')
  into v_url, v_key
  from vault.decrypted_secrets where name in ('wa_work_url', 'wa_work_key');
  if coalesce(v_url, '') !~ '^https?://' or length(coalesce(v_key, '')) < 32 then
    return 'off';
  end if;
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-wa-work-key', v_key),
    timeout_milliseconds := 10000);
  return 'called';
end;
$function$;

-- Supabase stops a job after two minutes and all it did is lost, so a big rent day might never have been queued.
-- Now each run ends after a minute, and the next, 5 minutes after it started, goes on.
drop function public.wa_find_missing_alerts();
CREATE FUNCTION public.wa_find_missing_alerts(p_seconds integer DEFAULT 60)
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
$function$;

revoke all on function public.wa_find_missing_alerts(integer) from public, anon, authenticated;

-- Meta's "sent" can get here before our own result: it is kept, and is not an error.
create or replace function public.wa_reply_result(p_key text, p_id uuid, p_wa_message_id text, p_sent boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.wa_messages
  set send_status = case when p_sent then 'sent' else 'failed' end,
      wa_message_id = case when p_sent then nullif(p_wa_message_id, '') end
  where id = p_id and direction = 'out' and send_status = 'reserved';
  if not found and not exists (select 1 from public.wa_messages where id = p_id and direction = 'out') then
    raise exception 'Reply not found' using errcode = 'P0002';
  end if;
end;
$$;
