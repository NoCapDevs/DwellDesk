-- WhatsApp assistant, task 9: record cash, approvals, complaint fixed; every joiner waits for the owner.
-- Spec: docs/specs/2026-12-26-wa-task-9-actions/spec.md

-- Where a complaint was updated. Set by wa_act_as for one action; everything else is the web.
alter table public.complaint_updates
  add column channel text not null default coalesce(nullif(current_setting('dwelldesk.channel', true), ''), 'web')
    check (channel in ('web', 'whatsapp'));
-- "Via WhatsApp" next to a payment or a new resident comes from here.
create index audit_log_entity_idx on public.audit_log (entity_id) where entity_id is not null;

-- ---------------------------------------------------------------------------
-- Everyone who joins through a link waits for the owner. They move in meanwhile. Bills use the
-- agreed rent, or the standard one when a warden set a different rent, as before.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_bed(p_token text, p_full_name text, p_phone text, p_work text, p_home_town text, p_family_name text, p_family_relation text, p_family_phone text, p_doc_type id_doc_type, p_notice_version text, p_accepted boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.invites;
  v_user uuid := auth.uid();
  v_name text := btrim(coalesce(p_full_name, ''));
  v_tenant uuid;
  v_tenancy uuid;
  v_invoice uuid;
  v_doc uuid := public.uuid_v7();
  v_path text;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into v from public.invites
  where id = (public.invite_for_token(p_token)).id for update;
  if v.id is null or v.monthly_rent is null then
    raise exception 'This joining link has expired. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  if v.used_at is not null then
    raise exception 'This joining link was already used' using errcode = '22023';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'Enter your full name' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_family_name, ''))) not between 1 and 120
     or p_family_phone is null or p_family_phone !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'Add a family contact we can call' using errcode = '22023';
  end if;
  if p_family_phone = p_phone then
    raise exception 'Use a family member''s number, not your own' using errcode = '22023';
  end if;
  if p_family_relation is null or p_family_relation not in ('Father', 'Mother', 'Guardian', 'Sibling', 'Spouse', 'Other') then
    raise exception 'Pick how they are related to you' using errcode = '22023';
  end if;
  if p_doc_type is null then
    raise exception 'Pick your ID type' using errcode = '22023';
  end if;
  if p_accepted is not true or p_notice_version is null then
    raise exception 'Please agree to the house rules and privacy notice' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.tenancies t join public.tenants x on x.id = t.tenant_id
    where t.org_id = v.org_id and (x.user_id = v_user or x.phone = p_phone) and t.status <> 'cancelled'
      and (t.move_out_date is null or t.move_out_date >= v.join_date)
  ) then
    raise exception 'You already have a bed here. Talk to your PG.' using errcode = '23505';
  end if;

  insert into public.tenants (org_id, full_name, phone, email, created_by, user_id, work, home_town,
                              family_name, family_relation, family_phone)
  values (v.org_id, v_name, p_phone, (select lower(email) from auth.users where id = v_user), v.created_by, v_user,
          nullif(btrim(coalesce(p_work, '')), ''), nullif(btrim(coalesce(p_home_town, '')), ''),
          btrim(p_family_name), p_family_relation, p_family_phone)
  on conflict (org_id, phone) do update
    set full_name = excluded.full_name, user_id = excluded.user_id, work = excluded.work,
        home_town = excluded.home_town, family_name = excluded.family_name,
        family_relation = excluded.family_relation, family_phone = excluded.family_phone,
        email = coalesce(excluded.email, public.tenants.email)
  returning id into v_tenant;

  insert into public.tenancies (org_id, property_id, tenant_id, status, join_date, created_by)
  values (v.org_id, v.property_id, v_tenant, 'active', v.join_date, v.created_by)
  returning id into v_tenancy;
  begin
    insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date, status)
    values (v.org_id, v.property_id, v.bed_id, v_tenancy, v.join_date, 'active');
  exception when exclusion_violation then
    raise exception 'Sorry, this bed was just taken. Ask your PG for a new link.' using errcode = '23P01';
  end;

  -- Rate rule: until the owner decides, bills use the standard rent.
  insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by)
  values (v.org_id, v_tenancy, v.join_date,
          case when v.needs_ok then coalesce(v.standard_rent, v.monthly_rent) else v.monthly_rent end,
          '[]'::jsonb, v.created_by);
  insert into public.rate_decisions (org_id, property_id, tenancy_id, invite_id, standard_rent, offered_rent, asked_by)
  values (v.org_id, v.property_id, v_tenancy, v.id, v.standard_rent, v.monthly_rent, v.created_by);

  if v.deposit > 0 then
    insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
    values (v.org_id, v.property_id, v_tenancy, 'deposit', v.join_date, v.created_by)
    returning id into v_invoice;
    insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
    values (v.org_id, v_invoice, v_tenancy, 'deposit', 'Security deposit', v.deposit, v.created_by);
  end if;

  insert into public.consents (org_id, tenancy_id, notice_version, rules_text)
  values (v.org_id, v_tenancy, p_notice_version,
          (select house_rules from public.property_settings where property_id = v.property_id));

  v_path := 'org/' || v.org_id || '/ids/' || v_doc;
  insert into public.id_documents (id, org_id, tenancy_id, doc_type, storage_path)
  values (v_doc, v.org_id, v_tenancy, p_doc_type, v_path);

  update public.invites set used_at = now(), tenancy_id = v_tenancy where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.joined', 'tenancies', v_tenancy);
  return jsonb_build_object('doc_id', v_doc, 'path', v_path, 'tenancy_id', v_tenancy);
end;
$function$;

-- Approving changes bills only if they aren't on the agreed rent yet. A flagged person can be
-- approved later.
CREATE OR REPLACE FUNCTION public.decide_rate(p_decision_id uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.rate_decisions;
  t public.tenancies;
  v_from date;
begin
  select * into r from public.rate_decisions where id = p_decision_id for update;
  if r.id is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  perform public.require_owner(r.org_id);
  if r.status = 'approved' or (r.status = 'flagged' and not p_approve) then
    raise exception 'You already decided this' using errcode = '22023';
  end if;
  select * into t from public.tenancies where id = r.tenancy_id;
  if t.status = 'cancelled' then
    raise exception 'This booking was cancelled' using errcode = '22023';
  end if;

  -- A rent the owner has changed since stands.
  if p_approve
     and not exists (select 1 from public.tenancy_terms where tenancy_id = t.id and effective_from > t.join_date)
     and exists (select 1 from public.tenancy_terms
                 where tenancy_id = t.id and effective_from = t.join_date and monthly_rent <> r.offered_rent) then
    -- The offered rent applies from the first day not yet billed.
    v_from := greatest(t.join_date, coalesce(t.bill_from, t.join_date),
      coalesce((select max(period_to) + 1 from public.invoices where tenancy_id = t.id and kind = 'rent'), t.join_date));
    if t.move_out_date is null or v_from <= t.move_out_date then
      if v_from = t.join_date then
        -- Nothing was billed on the standard term yet: it is replaced, not ended.
        delete from public.tenancy_terms where tenancy_id = t.id and effective_from = t.join_date;
      end if;
      insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by)
      values (t.org_id, t.id, v_from, r.offered_rent, '[]'::jsonb, auth.uid());
    end if;
  end if;
  update public.rate_decisions
     set status = case when p_approve then 'approved'::public.rate_status else 'flagged'::public.rate_status end,
         decided_by = auth.uid(), decided_at = now()
   where id = r.id;
  perform public.write_audit(r.org_id, case when p_approve then 'rate.approved' else 'rate.flagged' end,
    'rate_decisions', r.id);
end;
$function$;

-- The alert is still only about a different rent, as its words say (task 10 replaces it).
CREATE OR REPLACE FUNCTION public.wa_event(p_template text, p_about uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case p_template
    when 'dd_payment_waiting' then (
      select p.id::text from public.payments p
      where p.id = p_about and p.status = 'pending' and p.handover_id is null)
    when 'dd_cash_handover' then (
      select h.id::text from public.cash_handovers h
      where h.id = p_about and exists (
        select 1 from public.payments p where p.handover_id = h.id and p.status = 'pending'))
    when 'dd_rate_waiting' then (
      select r.id::text from public.rate_decisions r where r.id = p_about and r.status = 'waiting'
        and r.offered_rent is distinct from r.standard_rent
        and exists (select 1 from public.tenancies t where t.id = r.tenancy_id and t.status <> 'cancelled'))
    when 'dd_notice_waiting' then (
      select t.id || ':' || t.notice_request_on || ':' || coalesce(extract(epoch from t.notice_requested_at)::text, '')
      from public.tenancies t where t.id = p_about and t.notice_request_on is not null)
    when 'dd_complaint_new' then (
      select c.id::text from public.complaints c where c.id = p_about and c.status = 'open')
  end;
$function$;

CREATE OR REPLACE FUNCTION public.wa_answer(p_key text, p_message_id uuid, p_item text, p_tenancy_id uuid, p_room text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_max   constant integer := 10;
  v       record;
  v_owner boolean;
  v_today date := public.today_ist();
  v_out   jsonb;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select s.property_id, s.role, s.pg_name, i.user_id into v
  from public.wa_messages m
  join public.wa_identities i on i.id = m.identity_id and i.wa_id = m.wa_id
  cross join lateral public.wa_seats(i.user_id) s
  where m.id = p_message_id and m.direction = 'in' and m.work_status = 'working'
    and s.property_id = m.property_id and s.enabled;
  if v.property_id is null then
    return null;
  end if;
  v_owner := v.role = 'owner';

  case p_item
  when 'today' then
    select jsonb_build_object(
      'beds', count(*), 'filled', count(*) filter (where b.status in ('occupied', 'on_notice')))
      || case when v_owner then '{}'::jsonb else jsonb_build_object(
        'joining', count(*) filter (where b.status = 'reserved' and b.joining_on <= v_today + 7),
        'leaving', count(*) filter (where b.status = 'on_notice' and b.leaving_on <= v_today + 7)) end
    into v_out from public.bed_status b where b.property_id = v.property_id;
    v_out := v_out || (
      select jsonb_build_object('complaints', count(*),
        'old_complaints', count(*) filter (where c.created_at < now() - interval '48 hours'))
      from public.complaints c where c.property_id = v.property_id and c.status <> 'fixed');
    if v_owner then
      v_out := v_out || jsonb_build_object(
        'collected', (
          select coalesce(sum(p.amount), 0) from public.payments p
          where p.property_id = v.property_id and p.status = 'confirmed' and p.method <> 'deposit'
            and p.paid_on >= date_trunc('month', v_today)::date
            and p.paid_on < (date_trunc('month', v_today) + interval '1 month')::date),
        'late', (select count(*) from public.rent_owed(v.property_id) o where o.oldest_due < v_today),
        'overdue', (select coalesce(sum(o.overdue), 0) from public.rent_owed(v.property_id) o),
        'payments', (select count(*) from public.payments p where p.property_id = v.property_id and p.status = 'pending'),
        'rates', (select count(*) from public.rate_decisions r where r.property_id = v.property_id and r.status = 'waiting'
          and exists (select 1 from public.tenancies t where t.id = r.tenancy_id and t.status <> 'cancelled')),
        'notices', (
          select count(*) from public.tenancies t
          where t.property_id = v.property_id and t.notice_request_on is not null and t.move_out_date is null),
        'residents', (
          select count(*) from public.tenancies t
          where t.property_id = v.property_id and t.status = 'pending'
            and exists (select 1 from public.id_documents d where d.tenancy_id = t.id and d.status = 'uploaded')));
    else
      v_out := v_out || jsonb_build_object('cash_waiting', (
        select count(*) from public.payments p
        where p.property_id = v.property_id and p.status = 'pending' and p.recorded_by = v.user_id));
    end if;

  when 'rent_due' then
    select jsonb_build_object('count', count(*),
      'rows', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'room', x.room, 'due', x.due, 'oldest_due', x.oldest_due)
        order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
      || case when v_owner then jsonb_build_object('total', coalesce(sum(x.due), 0)) else '{}'::jsonb end
    into v_out
    from (select o.*, row_number() over (order by o.due desc, o.room, o.name) as n from public.rent_owed(v.property_id) o) x;

  when 'empty_beds' then
    with b as (
      select r.name as room, f.sort as fsort, r.sort as rsort, s.status, exists (
        select 1 from public.invites i where i.bed_id = s.bed_id and i.used_at is null and i.revoked_at is null
          and i.expires_at > now()) as held
      from public.bed_status s join public.rooms r on r.id = s.room_id join public.floors f on f.id = r.floor_id
      where s.property_id = v.property_id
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
    ) order by x.label, x.ord), '[]'::jsonb))
    into v_out
    from (
      select r.name as room, s.label, y.*
      from public.bed_status s
      join public.rooms r on r.id = s.room_id
      cross join lateral (values
        (s.tenancy_id, s.tenant_name, case when s.status = 'on_notice' then 'leaving' else 'staying' end,
         s.join_date, null::date, s.leaving_on, 1),
        (s.next_tenancy_id, s.next_tenant_name, 'joining', null::date, s.joining_on, null::date, 2),
        (null::uuid, null::text, case when s.status = 'blocked' then 'blocked' else 'empty' end,
         null::date, null::date, null::date, 3)
      ) as y(tenancy_id, name, status, join_date, joining_on, leaving_on, ord)
      where s.property_id = v.property_id
        and case when p_tenancy_id is not null then y.tenancy_id = p_tenancy_id
                 else r.name = p_room and case when y.ord = 3 then s.status in ('vacant', 'blocked') else y.tenancy_id is not null end end
    ) x
    left join public.rent_owed(v.property_id) o on o.tenancy_id = x.tenancy_id;

  when 'complaints' then
    select jsonb_build_object('count', count(*),
      'rows', coalesce(jsonb_agg(jsonb_build_object('room', x.room, 'category', x.category, 'fixing', x.status = 'in_progress',
        'days', x.days) order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
    into v_out
    from (
      select c.category, c.status, floor(extract(epoch from now() - c.created_at) / 86400)::integer as days,
             row_number() over (order by c.created_at, c.id) as n,
             (select r.name from public.bed_status s join public.rooms r on r.id = s.room_id
              where s.property_id = v.property_id and s.tenancy_id = c.tenancy_id limit 1) as room
      from public.complaints c where c.property_id = v.property_id and c.status <> 'fixed'
    ) x;

  when 'cash_with_warden' then
    -- Cash a warden recorded that the owner hasn't confirmed or rejected; handovers included.
    if v_owner then
      select jsonb_build_object('wardens', coalesce(jsonb_agg(jsonb_build_object(
        'name', x.name, 'count', x.n, 'amount', x.amount) order by x.amount desc, x.name), '[]'::jsonb))
      into v_out
      from (
        select coalesce(pr.full_name, 'Warden') as name, count(*) as n, sum(p.amount) as amount
        from public.payments p left join public.profiles pr on pr.id = p.recorded_by
        where p.property_id = v.property_id and p.status = 'pending' and p.method = 'cash' and p.recorded_role = 'warden'
        group by p.recorded_by, pr.full_name
      ) x;
    else
      select jsonb_build_object('count', count(*),
        'rows', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'amount', x.amount, 'paid_on', x.paid_on)
          order by x.n) filter (where x.n <= c_max), '[]'::jsonb))
      into v_out
      from (
        select public.wa_resident_name(p.tenancy_id) as name, p.amount, p.paid_on,
               row_number() over (order by p.paid_on, p.created_at, p.id) as n
        from public.payments p
        where p.property_id = v.property_id and p.status = 'pending' and p.method = 'cash' and p.recorded_by = v.user_id
      ) x;
    end if;
  else
    raise exception 'Unknown answer' using errcode = '22023';
  end case;

  return jsonb_build_object('pg', v.pg_name, 'role', v.role, 'today', v_today, 'data', v_out);
end;
$function$;

-- ---------------------------------------------------------------------------
-- Acting as the person who sent a message, for one web function. The caller puts back what it got.
-- ---------------------------------------------------------------------------
create function public.wa_act_as(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before text := coalesce(current_setting('request.jwt.claims', true), '');
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', '', true),
          set_config('dwelldesk.channel', 'whatsapp', true);
  return v_before;
end;
$$;
create function public.wa_act_done(p_before text)
returns void
language sql
security definer
set search_path = ''
as $$
  select set_config('request.jwt.claims', p_before, true),
         set_config('request.jwt.claim.sub', '', true),
         set_config('dwelldesk.channel', '', true);
$$;

-- The room someone is in now, or will join; null once they have moved out.
create function public.wa_room_of(p_tenancy_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select r.name
  from public.tenancies t
  join public.bed_status b on b.property_id = t.property_id and t.id in (b.tenancy_id, b.next_tenancy_id)
  join public.rooms r on r.id = b.room_id
  where t.id = p_tenancy_id
  order by (b.tenancy_id = t.id) desc limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Ask before saving: cash, or a complaint that is fixed. "cash_draft" keeps the amount while they
-- choose between two people; the question then belongs to that tap, so an older one can't change.
-- ---------------------------------------------------------------------------
create or replace function public.wa_ask_action(p_key text, p_message_id uuid, p_action text, p_details jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max    constant bigint := 10000000;   -- ₹1,00,000
  v        record;
  d        public.wa_pending_actions;
  c        public.complaints;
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
  if v.property_id is null then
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
      v_keep := v_keep || jsonb_build_object('tenancy_id', v_person);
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
$$;

create or replace function public.wa_run_action(p_key text, p_message_id uuid, p_action_id uuid, p_confirm boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  if v.property_id is null then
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
          v_id := public.record_payment((a.details ->> 'tenancy_id')::uuid, (a.details ->> 'amount')::bigint,
                                        'cash', null, (a.details ->> 'paid_on')::date);
          a.result := jsonb_build_object('payment_id', v_id,
            'waiting', (select p.status = 'pending' from public.payments p where p.id = v_id));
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
$$;

-- Choosing between two people isn't something to confirm yet.
create or replace function public.wa_waiting(p_key text, p_message_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return exists (
    select 1 from public.wa_sender(p_message_id) v
    join public.wa_pending_actions a on a.user_id = v.user_id and a.property_id = v.property_id
    where a.action <> 'cash_draft'
      and a.done_at is null and a.cancelled_at is null and a.expires_at > v.sent_at);
end;
$$;

-- Complaints that aren't fixed, in one room or the whole PG, oldest first.
create function public.wa_open_complaints(p_key text, p_message_id uuid, p_room text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null then
    return null;
  end if;
  return (
    select jsonb_build_object('count', count(*), 'rows', coalesce(
      jsonb_agg(jsonb_build_object('id', x.id, 'note', x.note, 'room', x.room) order by x.n) filter (where x.n <= 10), '[]'::jsonb))
    from (
      select c.id, c.note, r.room, row_number() over (order by c.created_at, c.id) as n
      from public.complaints c cross join lateral (select public.wa_room_of(c.tenancy_id) as room) r
      where c.property_id = v.property_id and c.status <> 'fixed' and (p_room is null or r.room = p_room)
    ) x);
end;
$$;

-- ---------------------------------------------------------------------------
-- Approvals. Owner only: a warden gets "not_owner" and nothing else.
-- ---------------------------------------------------------------------------
-- One payment, handover or new resident of a PG, and who dealt with it. Null: not at this PG.
create function public.wa_item(p_user_id uuid, p_property_id uuid, p_what text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p       public.payments;
  h       public.cash_handovers;
  r       public.rate_decisions;
  v_state text;
  v_by    uuid;
  v_at    timestamptz;
  v_out   jsonb;
begin
  if p_what = 'payment' then
    select * into p from public.payments where id = p_id and property_id = p_property_id;
    if p.id is null then
      return null;
    end if;
    v_state := case p.status when 'pending' then 'waiting' when 'confirmed' then 'approved' else 'sent_back' end;
    v_by := p.decided_by;
    v_at := p.decided_at;
    v_out := jsonb_build_object(
      'name', public.wa_resident_name(p.tenancy_id), 'room', public.wa_room_of(p.tenancy_id),
      'amount', p.amount, 'method', p.method, 'upi_ref', p.upi_ref, 'paid_on', p.paid_on,
      'by', case when p.recorded_role <> 'tenant' then coalesce(
        (select pr.full_name from public.profiles pr where pr.id = p.recorded_by), 'Warden') end);

  elsif p_what = 'handover' then
    select * into h from public.cash_handovers where id = p_id and property_id = p_property_id;
    if h.id is null then
      return null;
    end if;
    select case when bool_or(x.status = 'pending') then 'waiting'
                when bool_or(x.status = 'confirmed') then 'approved' else 'sent_back' end
    into v_state from public.payments x where x.handover_id = h.id;
    select x.decided_by, x.decided_at into v_by, v_at from public.payments x
    where x.handover_id = h.id and x.decided_at is not null
    order by x.decided_at desc, (x.status = 'confirmed') desc limit 1;
    -- What is still waiting; everything once nothing is.
    select jsonb_build_object(
      'by', coalesce((select pr.full_name from public.profiles pr where pr.id = h.handed_by), 'Warden'),
      'handed_on', h.handed_on, 'count', count(*), 'amount', coalesce(sum(x.amount), 0),
      'rows', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'amount', x.amount) order by x.n)
                       filter (where x.n <= 10), '[]'::jsonb))
    into v_out
    from (
      select y.amount, w.name, row_number() over (order by w.name, y.id) as n
      from public.payments y cross join lateral (select public.wa_resident_name(y.tenancy_id) as name) w
      where y.handover_id = h.id and (y.status = 'pending' or v_state <> 'waiting')
    ) x;

  elsif p_what = 'resident' then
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
        where l.entity_id in (p_id, case when p_what = 'handover' then (
                 select x.id from public.payments x where x.handover_id = p_id and x.decided_at = v_at
                 order by (x.status = 'confirmed') desc limit 1) end)
          and l.action in ('payment.confirmed', 'payment.rejected', 'cash_handover.confirmed', 'rate.approved', 'rate.flagged')
        order by l.created_at desc, l.entity_id = p_id desc limit 1), 'web'))) end;
end;
$$;

-- What is waiting at the PG, oldest first, 9 to a page.
create function public.wa_approvals(p_key text, p_message_id uuid, p_page integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
      select 'payment' as what, p.id, p.created_at from public.payments p
      where p.property_id = v.property_id and p.status = 'pending' and p.handover_id is null
      union all
      select 'handover', h.id, h.created_at from public.cash_handovers h
      where h.property_id = v.property_id and exists (
        select 1 from public.payments p where p.handover_id = h.id and p.status = 'pending')
      union all
      select 'resident', r.id, r.created_at from public.rate_decisions r join public.tenancies t on t.id = r.tenancy_id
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
      'notices', (select count(*) from public.tenancies t
        where t.property_id = v.property_id and t.notice_request_on is not null and t.move_out_date is null)));
end;
$$;

create function public.wa_approval(p_key text, p_message_id uuid, p_what text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
  v_item jsonb;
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
  v_item := public.wa_item(v.user_id, v.property_id, p_what, p_id);
  return case when v_item is null then jsonb_build_object('status', 'stale')
              else jsonb_build_object('status', 'ok', 'item', v_item) end;
end;
$$;

-- Approve, send back or flag: once, with the web's own functions. "item" is how it was before.
create function public.wa_decide(p_key text, p_message_id uuid, p_what text, p_id uuid, p_decision text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        record;
  v_item   jsonb;
  v_reason text := case p_reason when 'money' then 'Money not received' when 'amount' then 'Amount is wrong'
                                 when 'tenant' then 'Wrong tenant' end;
  v_before text;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if (p_what, p_decision) not in (('payment', 'approve'), ('payment', 'back'), ('handover', 'approve'),
                                  ('resident', 'approve'), ('resident', 'flag'))
     or (p_decision = 'back') <> (v_reason is not null) then
    raise exception 'Unknown decision' using errcode = '22023';
  end if;
  select * into v from public.wa_sender(p_message_id);
  if v.property_id is null then
    return null;
  elsif v.role <> 'owner' then
    return jsonb_build_object('status', 'not_owner');
  end if;
  -- We stopped before replying: this tap already did it.
  v_item := (select m.outcome -> 'decided' from public.wa_messages m where m.id = p_message_id);
  if v_item is not null then
    return jsonb_build_object('status', 'done', 'decision', p_decision, 'reason', v_reason, 'item', v_item);
  end if;

  -- The web takes the same locks, in the same order: whoever is second sees it is done.
  if p_what = 'resident' then
    perform 1 from public.rate_decisions where id = p_id and property_id = v.property_id for update;
  else
    perform 1 from public.payments
    where property_id = v.property_id and case p_what when 'payment' then id = p_id else handover_id = p_id end
    order by paid_on, created_at for update;
  end if;
  v_item := public.wa_item(v.user_id, v.property_id, p_what, p_id);
  if v_item is null then
    return jsonb_build_object('status', 'stale');
  elsif v_item ->> 'state' <> 'waiting' and not (v_item ->> 'state' = 'flagged' and p_decision = 'approve') then
    return jsonb_build_object('status', 'handled', 'item', v_item);
  end if;

  begin
    v_before := public.wa_act_as(v.user_id);
    case p_what
      when 'payment' then perform public.decide_payment(p_id, p_decision = 'approve', v_reason);
      when 'handover' then perform public.confirm_cash_handover(p_id);
      when 'resident' then perform public.decide_rate(p_id, p_decision = 'approve');
    end case;
    perform public.wa_act_done(v_before);
  exception when sqlstate '22023' or sqlstate 'P0002' or sqlstate '42501' then
    return jsonb_build_object('status', 'refused', 'reason', sqlerrm);
  end;
  update public.wa_messages set outcome = coalesce(outcome, '{}'::jsonb) || jsonb_build_object('decided', v_item - 'handled')
  where id = p_message_id;
  return jsonb_build_object('status', 'done', 'decision', p_decision, 'reason', v_reason, 'item', v_item);
end;
$$;

revoke execute on function public.wa_act_as(uuid) from public, anon, authenticated;
revoke execute on function public.wa_act_done(text) from public, anon, authenticated;
revoke execute on function public.wa_room_of(uuid) from public, anon, authenticated;
revoke execute on function public.wa_item(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.wa_open_complaints(text, uuid, text) from public;
revoke execute on function public.wa_approvals(text, uuid, integer) from public;
revoke execute on function public.wa_approval(text, uuid, text, uuid) from public;
revoke execute on function public.wa_decide(text, uuid, text, uuid, text, text) from public;
grant execute on function public.wa_open_complaints(text, uuid, text) to anon, authenticated;
grant execute on function public.wa_approvals(text, uuid, integer) to anon, authenticated;
grant execute on function public.wa_approval(text, uuid, text, uuid) to anon, authenticated;
grant execute on function public.wa_decide(text, uuid, text, uuid, text, text) to anon, authenticated;
