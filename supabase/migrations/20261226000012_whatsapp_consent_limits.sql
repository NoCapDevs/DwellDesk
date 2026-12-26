-- WhatsApp task 11: agreeing and stopping, off switches, Meta's daily limit, and email when WhatsApp
-- can't deliver. Spec: docs/specs/2026-12-26-wa-task-11-consent-limits/spec.md

-- ---------- switches ----------
-- One PG: `whatsapp_assistant` is "answers". App users have no write access to any of the three.
alter table public.property_settings
  add column whatsapp_actions  boolean not null default false,
  add column whatsapp_messages boolean not null default false;
update public.property_settings
set whatsapp_actions = true, whatsapp_messages = true where whatsapp_assistant;

-- For all PGs. One row.
create table public.wa_settings (
  id              boolean primary key default true check (id),
  assistant_on    boolean  not null default true,
  messages_on     boolean  not null default true,
  -- Meta: different people we may message first in any 24 hours.
  people_limit    integer  not null default 250 check (people_limit > 0),
  -- Of those, kept for approvals.
  approval_places integer  not null default 30 check (approval_places >= 0),
  emails_a_day    integer  not null default 300 check (emails_a_day >= 0),
  -- The web app has a mailbox. It says so each time it asks for messages.
  email_on        boolean  not null default false
);
alter table public.wa_settings enable row level security;
alter table public.wa_settings force row level security;
revoke all on public.wa_settings from anon, authenticated;
insert into public.wa_settings default values;

-- Is this part on for this PG? 'answers', 'actions' (needs answers) or 'messages'.
create function public.wa_on(p_property_id uuid, p_part text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select g.assistant_on and case p_part
      when 'answers'  then s.whatsapp_assistant
      when 'actions'  then s.whatsapp_assistant and s.whatsapp_actions
      when 'messages' then g.messages_on and s.whatsapp_messages end
    from public.wa_settings g, public.property_settings s
    where s.property_id = p_property_id), false);
$$;
revoke all on function public.wa_on(uuid, text) from public, anon, authenticated;

-- ---------- agreeing and stopping ----------
alter table public.wa_residents
  -- The privacy notice, and with it the wording of the box, they saw.
  add column notice_version text not null default '2026-12-26' check (notice_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
alter table public.wa_residents alter column notice_version drop default;
alter table public.resident_claims add column wa_agreed boolean not null default false;
create index tenants_phone_idx on public.tenants (phone);

create function public.wa_resident_choice(p_tenant_id uuid, p_on boolean, p_notice_version text, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  if p_on then
    insert into public.wa_residents as r (tenant_id, org_id, agreed_at, notice_version)
    select x.id, x.org_id, p_at, p_notice_version from public.tenants x where x.id = p_tenant_id
    on conflict (tenant_id) do update
      set agreed_at = excluded.agreed_at, stopped_at = null, notice_version = excluded.notice_version
      where r.stopped_at is not null
    returning r.org_id into v_org;
  else
    update public.wa_residents set stopped_at = now()
    where tenant_id = p_tenant_id and stopped_at is null returning org_id into v_org;
  end if;
  if v_org is not null then
    perform public.write_audit(v_org, case when p_on then 'whatsapp.agreed' else 'whatsapp.stopped' end,
      'tenants', p_tenant_id, case when p_on then jsonb_build_object('notice_version', p_notice_version) else '{}'::jsonb end);
  end if;
end;
$$;
revoke all on function public.wa_resident_choice(uuid, boolean, text, timestamptz) from public, anon, authenticated;

-- STOP and START count for the phone: every PG, as staff and as resident. START turns back on only
-- what they agreed to before.
create function public.wa_set_phone(p_wa_id text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  update public.wa_identities set alerts_on = p_on where wa_id = p_wa_id and alerts_on <> p_on;
  for v in
    select r.tenant_id, r.notice_version from public.tenants x
    join public.wa_residents r on r.tenant_id = x.id and (r.stopped_at is null) <> p_on
    where x.phone = '+' || p_wa_id
  loop
    perform public.wa_resident_choice(v.tenant_id, p_on, v.notice_version, now());
  end loop;
end;
$$;
revoke all on function public.wa_set_phone(text, boolean) from public, anon, authenticated;

create or replace function public.wa_set_alerts(p_key text, p_wa_id text, p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform public.wa_set_phone(p_wa_id, p_on);
  return exists (select 1 from public.wa_identities where wa_id = p_wa_id);
end;
$$;

-- The switch on an owner's or warden's WhatsApp page.
create function public.set_my_wa_alerts(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_wa text;
begin
  select wa_id into v_wa from public.wa_identities where user_id = auth.uid() and wa_id is not null;
  if v_wa is null or p_on is null then
    raise exception 'Connect your WhatsApp first' using errcode = 'P0002';
  end if;
  if p_on then
    update public.wa_identities set alerts_on = true where user_id = auth.uid() and not alerts_on;
  else
    perform public.wa_set_phone(v_wa, false);
  end if;
end;
$$;
revoke all on function public.set_my_wa_alerts(boolean) from public, anon;
grant execute on function public.set_my_wa_alerts(boolean) to authenticated;

-- The switch on a resident's page. The private link is the credential, as for the rest of that page.
create function public.tenant_whatsapp(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'on', exists (select 1 from public.wa_residents r where r.tenant_id = x.id and r.stopped_at is null),
    'sending', public.wa_on(t.property_id, 'messages'),
    'number_end', right(x.phone, 3))
  from public.tenancy_for_token(p_token) t join public.tenants x on x.id = t.tenant_id
  where t.status = 'active';
$$;
create function public.tenant_set_whatsapp(p_token text, p_on boolean, p_notice_version text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
begin
  if v.id is null then
    raise exception 'This link no longer works. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  if p_on is null or p_notice_version is null then
    raise exception 'Something went wrong. Please reload.' using errcode = '22023';
  end if;
  if p_on then
    perform public.wa_resident_choice(v.tenant_id, true, p_notice_version, now());
  else
    perform public.wa_set_phone((select substr(x.phone, 2) from public.tenants x where x.id = v.tenant_id), false);
  end if;
end;
$$;
revoke all on function public.tenant_whatsapp(text), public.tenant_set_whatsapp(text, boolean, text) from public;
grant execute on function public.tenant_whatsapp(text), public.tenant_set_whatsapp(text, boolean, text) to anon, authenticated;

-- The box on the two forms. New argument, so the old versions go.
drop function public.join_bed(text, text, text, text, text, text, text, text, public.id_doc_type, text, boolean);
drop function public.submit_residents_claim(text, uuid, text, text, text, text, text, text, text, public.id_doc_type, text, boolean);
CREATE OR REPLACE FUNCTION public.join_bed(p_token text, p_full_name text, p_phone text, p_work text, p_home_town text, p_family_name text, p_family_relation text, p_family_phone text, p_doc_type id_doc_type, p_notice_version text, p_accepted boolean, p_whatsapp boolean DEFAULT false)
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

  perform public.wa_resident_choice(v_tenant, coalesce(p_whatsapp, false), p_notice_version, now());

  v_path := 'org/' || v.org_id || '/ids/' || v_doc;
  insert into public.id_documents (id, org_id, tenancy_id, doc_type, storage_path)
  values (v_doc, v.org_id, v_tenancy, p_doc_type, v_path);

  update public.invites set used_at = now(), tenancy_id = v_tenancy where id = v.id;
  perform public.write_audit(v.org_id, 'tenancy.joined', 'tenancies', v_tenancy);
  return jsonb_build_object('doc_id', v_doc, 'path', v_path, 'tenancy_id', v_tenancy);
end;
$function$;
revoke all on function public.join_bed(text, text, text, text, text, text, text, text, public.id_doc_type, text, boolean, boolean) from public, anon;
grant execute on function public.join_bed(text, text, text, text, text, text, text, text, public.id_doc_type, text, boolean, boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.submit_residents_claim(p_token text, p_bed_id uuid, p_full_name text, p_phone text, p_work text, p_home_town text, p_family_name text, p_family_relation text, p_family_phone text, p_doc_type id_doc_type, p_notice_version text, p_accepted boolean, p_whatsapp boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  l public.residents_links := public.residents_link_for_token(p_token);
  v_user uuid := auth.uid();
  v_email text;
  v_bed public.beds;
  v_claim uuid;
  v_doc uuid := public.uuid_v7();
  v_path text;
begin
  if v_user is null then
    raise exception 'Please sign in first' using errcode = '42501';
  end if;
  if l.id is null then
    raise exception 'This link isn''t valid. Ask your warden for the right one.' using errcode = 'P0002';
  end if;
  if l.locked_at is not null or l.closes_at <= now() then
    raise exception 'This link has closed. Talk to your warden.' using errcode = '22023';
  end if;
  select * into v_bed from public.beds where id = p_bed_id and property_id = l.property_id;
  if v_bed.id is null then
    raise exception 'Pick your room and bed' using errcode = '22023';
  end if;
  if v_bed.blocked or v_bed.id = any (l.empty_bed_ids) then
    raise exception 'That bed isn''t available. Pick your own bed.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_full_name, ''))) not between 1 and 120 then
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
  if p_doc_type is null then
    raise exception 'Pick your ID type' using errcode = '22023';
  end if;
  if p_accepted is not true or p_notice_version is null then
    raise exception 'Please agree to the house rules and privacy notice' using errcode = '22023';
  end if;
  if exists (select 1 from public.resident_claims
             where link_id = l.id and user_id = v_user and status in ('waiting', 'confirmed')) then
    raise exception 'You''ve already sent your details' using errcode = '23505';
  end if;

  select lower(email) into v_email from auth.users where id = v_user and email_confirmed_at is not null;
  begin
    insert into public.resident_claims (org_id, property_id, link_id, bed_id, user_id, source,
      full_name, phone, email, work, home_town, family_name, family_relation, family_phone, wa_agreed)
    values (l.org_id, l.property_id, l.id, v_bed.id, v_user, 'resident',
      btrim(p_full_name), p_phone, v_email, nullif(btrim(coalesce(p_work, '')), ''),
      nullif(btrim(coalesce(p_home_town, '')), ''), btrim(p_family_name), p_family_relation, p_family_phone, coalesce(p_whatsapp, false))
    returning id into v_claim;
  exception when unique_violation then
    raise exception 'Someone has already said this bed is theirs. Pick your own bed, or talk to your warden.'
      using errcode = '23505';
  end;

  insert into public.consents (org_id, claim_id, notice_version, rules_text)
  values (l.org_id, v_claim, p_notice_version,
          (select house_rules from public.property_settings where property_id = l.property_id));
  v_path := 'org/' || l.org_id || '/ids/' || v_doc;
  insert into public.id_documents (id, org_id, claim_id, doc_type, storage_path)
  values (v_doc, l.org_id, v_claim, p_doc_type, v_path);

  perform public.write_audit(l.org_id, 'claim.submitted', 'resident_claims', v_claim);
  return jsonb_build_object('doc_id', v_doc, 'path', v_path);
end;
$function$;
revoke all on function public.submit_residents_claim(text, uuid, text, text, text, text, text, text, text, public.id_doc_type, text, boolean, boolean) from public, anon;
grant execute on function public.submit_residents_claim(text, uuid, text, text, text, text, text, text, text, public.id_doc_type, text, boolean, boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.lock_residents(p_property_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := public.require_pg_owner(p_property_id);
  l public.residents_links;
  c public.resident_claims;
  v_waiting integer;
  v_today date := public.today_ist();
  v_tenancy uuid;
  v_invoice uuid;
  v_count integer := 0;
begin
  select * into l from public.residents_links where property_id = p_property_id for update;
  if l.id is null then
    raise exception 'This PG has no residents'' link' using errcode = 'P0002';
  end if;
  if l.locked_at is not null then
    raise exception 'The resident list is already locked' using errcode = '22023';
  end if;
  select count(*) into v_waiting from public.resident_claims where link_id = l.id and status = 'waiting';
  if v_waiting > 0 then
    raise exception 'Check the % waiting first', v_waiting using errcode = '22023';
  end if;

  for c in select * from public.resident_claims where link_id = l.id and status = 'confirmed'
           order by created_at loop
    v_tenancy := public.add_tenant(c.bed_id, c.full_name, c.phone, c.email, v_today, c.monthly_rent);
    -- Bills start next month; this month is settled by the opening balance below.
    update public.tenancies set bill_from = (date_trunc('month', v_today) + interval '1 month')::date
    where id = v_tenancy;
    update public.tenants
       set user_id = coalesce(c.user_id, user_id), work = c.work, home_town = c.home_town,
           family_name = c.family_name, family_relation = c.family_relation, family_phone = c.family_phone
     where id = (select tenant_id from public.tenancies where id = v_tenancy);
    if not c.paid_this_month then
      insert into public.invoices (org_id, property_id, tenancy_id, kind, due_date, created_by)
      values (v_org, p_property_id, v_tenancy, 'opening', v_today, auth.uid())
      returning id into v_invoice;
      insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
      values (v_org, v_invoice, v_tenancy, 'opening', 'This month''s rent', c.monthly_rent, auth.uid());
    end if;
    if c.deposit_held > 0 then
      insert into public.deposit_ledger (org_id, property_id, tenancy_id, kind, amount, note, on_date, created_by)
      values (v_org, p_property_id, v_tenancy, 'received', c.deposit_held, 'Held before DwellDesk', v_today, auth.uid());
    end if;
    update public.id_documents set tenancy_id = v_tenancy,
      status = case when status = 'uploaded' then 'accepted'::public.id_doc_status else status end
    where claim_id = c.id;
    update public.consents set tenancy_id = v_tenancy where claim_id = c.id;
    update public.resident_claims set tenancy_id = v_tenancy where id = c.id;
    if c.source = 'resident' then
      perform public.wa_resident_choice((select tenant_id from public.tenancies where id = v_tenancy), c.wa_agreed,
        (select k.notice_version from public.consents k where k.claim_id = c.id order by k.accepted_at desc limit 1), c.created_at);
    end if;
    v_count := v_count + 1;
  end loop;

  update public.residents_links set locked_at = now(), locked_by = auth.uid() where id = l.id;
  perform public.write_audit(v_org, 'residents.locked', 'properties', p_property_id,
    jsonb_build_object('residents', v_count));
  return v_count;
end;
$function$;

-- ---------- the switches, where they count ----------
CREATE OR REPLACE FUNCTION public.wa_seats(p_user_id uuid)
 RETURNS TABLE(org_id uuid, property_id uuid, role membership_role, pg_name text, enabled boolean, is_current boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select a.org_id, a.property_id, a.role, p.name, public.wa_on(a.property_id, 'answers'),
         coalesce(i.active_property_id = a.property_id, false)
  from public.wa_pg_access a
  join public.properties p on p.id = a.property_id
  join public.memberships m
    on m.org_id = a.org_id and m.user_id = a.user_id and m.status = 'active' and m.role = a.role
  left join public.wa_identities i on i.user_id = a.user_id
  where a.user_id = p_user_id
    and (a.role = 'owner' or exists (
      select 1 from public.membership_properties mp
      where mp.membership_id = m.id and mp.property_id = a.property_id));
$function$;
CREATE OR REPLACE FUNCTION public.start_wa_link(p_property_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prop public.properties;
  v_role public.membership_role;
  v_code text;
  v_hash text;
  v_exp  timestamptz := now() + interval '10 minutes';
begin
  select * into v_prop from public.properties where id = p_property_id;
  if v_prop.id is null or v_prop.id not in (select public.auth_property_ids(v_prop.org_id)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  if not public.wa_on(v_prop.id, 'answers') then
    raise exception 'WhatsApp isn''t switched on for this PG yet' using errcode = '55000';
  end if;
  select m.role into v_role from public.memberships m
  where m.org_id = v_prop.org_id and m.user_id = auth.uid() and m.status = 'active';
  if v_role = 'warden' and not exists (
       select 1 from public.wa_seats(auth.uid()) s where s.property_id = v_prop.id) then
    raise exception 'Ask the owner to choose you for WhatsApp first' using errcode = '55000';
  end if;
  if exists (select 1 from public.wa_identities where user_id = auth.uid() and wa_id is not null) then
    raise exception 'Your WhatsApp is already connected. Unlink it first to use another number.' using errcode = '23505';
  end if;

  perform pg_advisory_xact_lock(hashtext('wa_link_code:' || auth.uid()));
  delete from public.wa_link_codes
  where (user_id = auth.uid() and used_at is null) or expires_at < now() - interval '1 day';
  loop
    v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
    v_hash := public.wa_code_hash(v_code);
    insert into public.wa_link_codes (code_hash, user_id, org_id, property_id, expires_at)
    values (v_hash, auth.uid(), v_prop.org_id, v_prop.id, v_exp)
    on conflict (code_hash) do nothing;
    exit when found;
  end loop;
  return jsonb_build_object('code', v_code, 'expires_at', v_exp);
end;
$function$;
CREATE OR REPLACE FUNCTION public.wa_link_status(p_property_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_id  public.wa_identities;
begin
  select org_id into v_org from public.properties where id = p_property_id;
  if v_org is null or p_property_id not in (select public.auth_property_ids(v_org)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  select * into v_id from public.wa_identities where user_id = auth.uid();
  return jsonb_build_object(
    'connected', v_id.wa_id is not null,
    'number_end', right(v_id.wa_id, 3),
    'ask', v_id.wa_id is null and v_id.disconnected_at is null
      and public.wa_on(p_property_id, 'answers')
      and (public.auth_is_owner(v_org)
           or exists (select 1 from public.wa_seats(auth.uid()) s where s.property_id = p_property_id)));
end;
$function$;
CREATE OR REPLACE FUNCTION public.my_wa_links(p_property_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prop public.properties;
  v_role public.membership_role;
begin
  select * into v_prop from public.properties where id = p_property_id;
  if v_prop.id is null or v_prop.id not in (select public.auth_property_ids(v_prop.org_id)) then
    raise exception 'PG not found' using errcode = 'P0002';
  end if;
  select m.role into v_role from public.memberships m
  where m.org_id = v_prop.org_id and m.user_id = auth.uid() and m.status = 'active';

  return jsonb_build_object(
    'enabled', public.wa_on(v_prop.id, 'answers'),
    'messages', public.wa_on(v_prop.id, 'messages'),
    'role', v_role,
    'allowed', v_role = 'owner' or exists (
      select 1 from public.wa_seats(auth.uid()) s where s.property_id = v_prop.id),
    'mine', (
      select jsonb_build_object('number_end', right(i.wa_id, 3), 'alerts_on', i.alerts_on)
      from public.wa_identities i where i.user_id = auth.uid() and i.wa_id is not null),
    'wardens', case when v_role = 'owner' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'name', coalesce(pr.full_name, 'Warden'),
        'chosen', a.user_id is not null,
        'number_end', case when a.user_id is not null then right(i.wa_id, 3) end
      ) order by pr.full_name, m.created_at)
      from public.memberships m
      join public.membership_properties mp on mp.membership_id = m.id and mp.property_id = v_prop.id
      left join public.profiles pr on pr.id = m.user_id
      left join public.wa_pg_access a on a.property_id = v_prop.id and a.role = 'warden' and a.user_id = m.user_id
      left join public.wa_identities i on i.user_id = m.user_id
      where m.org_id = v_prop.org_id and m.status = 'active' and m.role = 'warden'
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$function$;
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
  v_word text := case when p_kind = 'text' then lower(btrim(p_body, E' \t\r\n')) end;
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
                              'property_id', v_seat.property_id, 'pgs', v_pgs,
                              'messages', public.wa_on(v_seat.property_id, 'messages'));
  end if;

  -- STOP counts from the moment it arrives, whoever sent it and whatever is switched off.
  v_word := case when v_word in ('stop', 'start') then v_word end;
  if v_word is not null then
    perform set_config('dwelldesk.channel', 'whatsapp', true);
    perform public.wa_set_phone(p_wa_id, v_word = 'start');
    perform set_config('dwelldesk.channel', '', true);
  end if;

  -- "Yes, fixed" or "Not fixed", from the resident whose complaint it is.
  if p_kind = 'button' and p_body ~ '^(works|notfixed):[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}@[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    select t.id, t.org_id, t.property_id, p.name into v_res
    from public.complaints c
    join public.tenancies t on t.id = c.tenancy_id and t.status <> 'cancelled'
    join public.tenants x on x.id = t.tenant_id and x.phone = '+' || p_wa_id
    join public.properties p on p.id = t.property_id
    where public.wa_on(p.id, 'actions') and c.id = substring(p_body from ':([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})@')::uuid;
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

  -- A resident who agreed to our messages, stopped or not. They can't ask questions, so what they typed isn't kept.
  select t.id, t.org_id, t.property_id, p.name into v_res
  from public.tenants x
  join public.wa_residents r on r.tenant_id = x.id
  join public.tenancies t on t.tenant_id = x.id and t.status = 'active'
  join public.properties p on p.id = t.property_id
  where x.phone = '+' || p_wa_id
    and (v_word is not null or public.wa_on(p.id, 'messages') or public.wa_on(p.id, 'answers'))
  order by t.join_date desc, t.id limit 1;
  if v_res.id is not null then
    insert into public.wa_messages (direction, wa_id, org_id, property_id, tenancy_id, wa_message_id, kind)
    values ('in', p_wa_id, v_res.org_id, v_res.property_id, v_res.id, p_message_id, p_kind);
    return jsonb_build_object('result',
      case v_word when 'stop' then 'resident_off' when 'start' then 'resident_on' else 'resident' end, 'pg_name', v_res.name);
  end if;

  -- Unknown (or no longer has a PG): no text kept.
  insert into public.wa_messages (direction, wa_id, wa_message_id, kind) values ('in', p_wa_id, p_message_id, p_kind);
  return jsonb_build_object('result', 'unknown');
end;
$function$;
CREATE OR REPLACE FUNCTION public.wa_claim_inbound(p_key text, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_out jsonb;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.wa_messages
  set work_status = 'failed', updated_at = now(),
      error = case when created_at < now() - interval '24 hours' then 'expired' else 'gave_up' end
  where work_status in ('waiting', 'working') and next_try_at <= now()
    and (created_at < now() - interval '24 hours' or attempts >= 4);

  -- One message per phone, the oldest. A worker that dies loses its claim after 2 minutes.
  with due as (
    select m.id from public.wa_messages m
    where m.work_status in ('waiting', 'working') and m.next_try_at <= now()
      and not exists (
        select 1 from public.wa_messages o
        where o.wa_id = m.wa_id and o.seq < m.seq and o.work_status in ('waiting', 'working'))
    order by m.seq limit least(greatest(coalesce(p_limit, 10), 1), 50)
    for update skip locked
  ), claimed as (
    update public.wa_messages m
    set work_status = 'working', attempts = m.attempts + 1, next_try_at = now() + interval '2 minutes', updated_at = now()
    from due where m.id = due.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'attempt', c.attempts, 'from', c.wa_id, 'kind', c.kind, 'body', c.body,
    -- Access is checked again: it may have ended while the message waited.
    'outcome', case when c.outcome ->> 'result' in ('known', 'paused') and not exists (
        select 1 from public.wa_identities i
        cross join lateral public.wa_seats(i.user_id) s
        where i.id = c.identity_id and i.wa_id = c.wa_id and s.property_id = c.property_id)
      then '{"result": "unknown"}'::jsonb when c.outcome ->> 'result' = 'known'
      then c.outcome || jsonb_build_object('actions', public.wa_on(c.property_id, 'actions'))
      else c.outcome end
  ) order by c.seq), '[]'::jsonb)
  into v_out from claimed c;
  return v_out;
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
    if v_in.kind <> 'button' and coalesce(v_in.outcome ->> 'result', '') not in ('resident_off', 'resident_on') and exists (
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
$function$;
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
$function$;
CREATE OR REPLACE FUNCTION public.wa_decide(p_key text, p_message_id uuid, p_what text, p_id uuid, p_decision text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if v.property_id is null or not public.wa_on(v.property_id, 'actions') then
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
$function$;
CREATE OR REPLACE FUNCTION public.wa_fix_complaint(p_key text, p_message_id uuid, p_complaint_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if v.property_id is null or not public.wa_on(v.property_id, 'actions') then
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
$function$;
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
         case when p_template in ('cash_approval', 'proof_approval', 'new_tenant') then 1 else 2 end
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
$function$;
CREATE OR REPLACE FUNCTION public.wa_queue_resident(p_tenancy_id uuid, p_template text, p_event text, p_about uuid, p_raised timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where t.id = p_tenancy_id and t.status = 'active' and public.wa_on(t.property_id, 'messages')
  on conflict (dedupe_key) do update
    set send_status = 'queued', next_try_at = now(), attempts = 0, first_try_at = null, stuck = false,
        error = null, wa_message_id = null, updated_at = now()
    where m.send_status = 'skipped';
  get diagnostics n = row_count;
  return n;
end;
$function$;
CREATE OR REPLACE FUNCTION public.wa_find_missing_alerts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v record;
  n integer := 0;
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
$function$;

-- ---------- email, and Meta's daily limit ----------
-- 'email': WhatsApp couldn't, an email is next. 'emailing': being sent. 'emailed': done.
alter table public.wa_messages drop constraint wa_messages_send_status_check;
alter table public.wa_messages add constraint wa_messages_send_status_check check (send_status in
  ('queued', 'reserved', 'sent', 'delivered', 'read', 'failed', 'unclear', 'skipped', 'email', 'emailing', 'emailed'));
alter table public.wa_messages
  add column place_at   timestamptz,   -- took (or shared) one of Meta's places
  add column emailed_at timestamptz;   -- an email was tried: once per message
create index wa_messages_place_idx on public.wa_messages (place_at) where place_at is not null;
create index wa_messages_emailed_idx on public.wa_messages (emailed_at) where emailed_at is not null;
drop index public.wa_messages_outbox_idx;
create index wa_messages_outbox_idx on public.wa_messages (next_try_at)
  where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear', 'email', 'emailing');

-- Where this message can still be emailed: a confirmed sign-in address, and only once.
create function public.wa_email_of(p_message_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(lower(u.email), '')
  from public.wa_messages m
  left join public.wa_identities i on i.id = m.identity_id
  left join public.tenancies t on t.id = m.tenancy_id
  left join public.tenants x on x.id = t.tenant_id
  join auth.users u on u.id = coalesce(i.user_id, x.user_id) and u.email_confirmed_at is not null
  where m.id = p_message_id and m.emailed_at is null and (select g.email_on from public.wa_settings g);
$$;
revoke all on function public.wa_email_of(uuid) from public, anon, authenticated;

create function public.wa_next_morning() returns timestamptz
language sql stable set search_path = '' as $$
  select (public.today_ist() + 1 + time '09:00') at time zone 'Asia/Kolkata';
$$;
revoke all on function public.wa_next_morning() from public, anon, authenticated;

-- WhatsApp didn't take it. Tries after 1, 5 and 30 minutes, then one email. What can't work now
-- (p_stuck) is emailed at once. With no email possible, WhatsApp every hour: no alert is missed.
create function public.wa_alert_failed(p_id uuid, p_stuck boolean, p_unclear boolean, p_error text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m public.wa_messages;
  v_email boolean;
begin
  select * into m from public.wa_messages where id = p_id for update;
  v_email := (p_stuck or m.attempts >= 4) and public.wa_email_of(p_id) is not null;
  update public.wa_messages
  set send_status = case when v_email then 'email' when p_unclear then 'unclear' else 'queued' end,
      stuck = p_stuck, error = left(nullif(p_error, ''), 60), updated_at = now(),
      place_at = case when p_unclear then place_at end,   -- refused: Meta didn't count it
      next_try_at = now() + case
        when v_email then interval '0'
        when p_stuck then interval '1 hour'
        when p_unclear and attempts <= 3 then interval '10 minutes'
        else public.wa_alert_backoff(attempts) end
  where id = p_id returning send_status into m.send_status;
  return m.send_status;
end;
$$;
revoke all on function public.wa_alert_failed(uuid, boolean, boolean, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.wa_alert_result(p_key text, p_id uuid, p_attempt integer, p_result text, p_wa_message_id text, p_error text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_status text;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_result not in ('sent', 'retry', 'stuck', 'unclear') then
    raise exception 'Bad result' using errcode = '22023';
  end if;
  -- Still ours: neither claimed again nor settled by Meta's own update.
  perform 1 from public.wa_messages
  where id = p_id and kind = 'alert' and send_status = 'reserved' and attempts = p_attempt for update;
  if found then
    if p_result <> 'sent' then
      update public.wa_messages set wa_message_id = null where id = p_id;
      return public.wa_alert_failed(p_id, p_result = 'stuck', p_result = 'unclear', p_error);
    end if;
    update public.wa_messages
    set send_status = 'sent', wa_message_id = nullif(p_wa_message_id, ''), stuck = false, error = null, updated_at = now()
    where id = p_id returning send_status into v_status;
  end if;
  if v_status is null then
    -- Meta's delivery update got here first: keep it, and note the id for later updates.
    update public.wa_messages set wa_message_id = nullif(p_wa_message_id, '')
    where id = p_id and kind = 'alert' and wa_message_id is null and p_result = 'sent' and attempts = p_attempt
    returning send_status into v_status;
  end if;
  return v_status;
end;
$function$;
CREATE OR REPLACE FUNCTION public.wa_status(p_key text, p_wa_message_id text, p_ref text, p_status text, p_error text, p_retry boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.wa_messages;
  v_ref uuid := case when p_ref ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_ref::uuid end;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v from public.wa_messages
  where direction = 'out' and (wa_message_id = p_wa_message_id or id = v_ref)
  order by (wa_message_id = p_wa_message_id) desc nulls last limit 1
  for update;
  if v.id is null then
    return false;
  end if;

  if (p_status = 'read' and v.send_status <> 'read')
     or (p_status = 'delivered' and v.send_status not in ('read', 'delivered'))
     or (p_status = 'sent' and v.send_status in ('reserved', 'unclear')) then
    update public.wa_messages
    set send_status = p_status, stuck = false, error = null, updated_at = now(),
        wa_message_id = coalesce(wa_message_id, nullif(p_wa_message_id, ''))
    where id = v.id;
    return true;
  end if;
  if p_status = 'failed' and v.send_status in ('reserved', 'unclear', 'sent') then
    if v.kind = 'alert' then
      perform public.wa_alert_failed(v.id, not coalesce(p_retry, false), false, p_error);
    else
      update public.wa_messages
      set send_status = 'failed', error = left(nullif(p_error, ''), 60), updated_at = now() where id = v.id;
    end if;
    return true;
  end if;
  return false;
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
  if p_open then
    perform public.wa_tidy_alerts();
  end if;
  if not exists (
       select 1 from public.wa_messages where work_status in ('waiting', 'working') and next_try_at <= now())
     and not (p_open and exists (
       select 1 from public.wa_messages
       where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear', 'email', 'emailing') and next_try_at <= now())) then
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
    and (kind <> 'alert' or send_status not in ('queued', 'reserved', 'unclear', 'email', 'emailing'));
  get diagnostics n = row_count;
  return n;
end;
$function$;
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
$function$;

create or replace function public.wa_tidy_alerts() returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- We stopped while emailing, so it may have gone: not emailed again, WhatsApp keeps trying.
  update public.wa_messages m
  set send_status = 'queued', error = 'email_unsure', next_try_at = now() + interval '1 hour', updated_at = now()
  where m.kind = 'alert' and m.send_status = 'emailing' and m.next_try_at <= now();
  -- The mailbox was taken away.
  update public.wa_messages m
  set send_status = 'queued', updated_at = now()
  where m.kind = 'alert' and m.send_status = 'email' and not (select g.email_on from public.wa_settings g);

  update public.wa_messages m
  set send_status = 'skipped', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear', 'email') and m.next_try_at <= now()
    and starts_with(m.dedupe_key, m.template || ':' || public.wa_event(m.template, m.about_id) || ':') is not true;
  -- A resident who stopped, or left: dropped for good.
  update public.wa_messages m
  set send_status = 'failed', error = 'stopped', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear', 'email') and m.next_try_at <= now()
    and m.tenancy_id is not null and not exists (
      select 1 from public.tenancies t
      join public.wa_residents r on r.tenant_id = t.tenant_id and r.stopped_at is null
      where t.id = m.tenancy_id and t.status = 'active');
  update public.wa_messages m
  set send_status = 'failed', error = 'no_access', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear', 'email') and m.next_try_at <= now()
    and m.identity_id is not null and not exists (
      select 1 from public.wa_identities i cross join lateral public.wa_seats(i.user_id) s
      where i.id = m.identity_id and s.property_id = m.property_id);
  -- Switched off, or an owner or warden who sent STOP: held.
  update public.wa_messages m
  set send_status = 'queued', next_try_at = now() + interval '15 minutes', updated_at = now()
  where m.kind = 'alert' and m.send_status in ('queued', 'reserved', 'unclear', 'email') and m.next_try_at <= now()
    and not (public.wa_on(m.property_id, 'messages') and (m.tenancy_id is not null or exists (
      select 1 from public.wa_identities i where i.id = m.identity_id and i.wa_id is not null and i.alerts_on)));
end;
$$;

create or replace function public.wa_claim_alerts_if(p_open boolean, p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g        public.wa_settings;
  v        public.wa_messages;
  v_to     text;
  v_wrote  boolean;
  v_placed boolean;
  v_used   integer;
  v_n      integer := 0;
  v_out    jsonb := '[]'::jsonb;
begin
  if not p_open then
    return v_out;
  end if;
  -- One at a time, or two senders would both take the last place.
  perform pg_advisory_xact_lock(hashtext('wa_claim_alerts'));
  perform public.wa_tidy_alerts();
  select * into g from public.wa_settings;
  select count(distinct wa_id) into v_used from public.wa_messages where place_at > now() - interval '24 hours';

  -- Approvals first, rent last, then oldest. A claim whose sender died is free again after 5 minutes.
  for v in
    select * from public.wa_messages
    where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear') and next_try_at <= now()
    order by priority, created_at, seq limit 300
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
$$;

-- p_email: this web app has a mailbox.
drop function public.wa_claim_alerts(text, integer);
create function public.wa_claim_alerts(p_key text, p_limit integer, p_email boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.wa_settings set email_on = coalesce(p_email, false) where email_on is distinct from coalesce(p_email, false);
  return public.wa_claim_alerts_if(public.wa_open_hours(now()), p_limit);
end;
$$;

-- Emails to send now, marked before they go so none goes twice. No name, amount or phone number.
create function public.wa_claim_emails_if(p_open boolean, p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v       public.wa_messages;
  v_to    text;
  v_left  integer;
  v_out   jsonb := '[]'::jsonb;
begin
  if not p_open then
    return v_out;
  end if;
  perform pg_advisory_xact_lock(hashtext('wa_claim_alerts'));
  perform public.wa_tidy_alerts();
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
    where kind = 'alert' and send_status = 'email' and next_try_at <= now()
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
$$;
create function public.wa_claim_emails(p_key text, p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return public.wa_claim_emails_if(public.wa_open_hours(now()), p_limit);
end;
$$;

-- p_error: '' when it went, else 'email_failed' or 'email_unsure'. Then WhatsApp every hour.
create function public.wa_email_result(p_key text, p_id uuid, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if coalesce(p_error, '') not in ('', 'email_failed', 'email_unsure') then
    raise exception 'Bad result' using errcode = '22023';
  end if;
  update public.wa_messages
  set send_status = case when coalesce(p_error, '') = '' then 'emailed' else 'queued' end,
      error = coalesce(nullif(p_error, ''), error), next_try_at = now() + interval '1 hour', updated_at = now()
  where id = p_id and kind = 'alert' and send_status = 'emailing';
end;
$$;
revoke all on function public.wa_claim_alerts(text, integer, boolean), public.wa_claim_emails(text, integer),
  public.wa_email_result(text, uuid, text), public.wa_claim_emails_if(boolean, integer) from public, anon, authenticated;
grant execute on function public.wa_claim_alerts(text, integer, boolean), public.wa_claim_emails(text, integer),
  public.wa_email_result(text, uuid, text) to anon;
