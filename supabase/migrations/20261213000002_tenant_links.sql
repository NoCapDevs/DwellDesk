-- Tenant links, tenant page data and reminders (roadmap 1.15, 1.14, 1.12 tenant parts).
-- Spec: docs/specs/2026-12-13-tenant-page/spec.md

-- Per-PG key for tenant link tokens. Readable only by security-definer functions.
create table public.org_secrets (
  org_id      uuid primary key references public.organizations (id),
  link_key    bytea not null default extensions.gen_random_bytes(32),
  created_at  timestamptz not null default now()
);
revoke all on public.org_secrets from anon, authenticated;
alter table public.org_secrets enable row level security;
alter table public.org_secrets force row level security;
-- No policies: nobody reads this table directly.

create table public.tenant_links (
  id          uuid primary key default public.uuid_v7(),
  org_id      uuid not null,
  tenancy_id  uuid not null,
  version     integer not null check (version > 0),
  token_hash  bytea not null unique,
  created_by  uuid not null references auth.users (id),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  foreign key (org_id, tenancy_id) references public.tenancies (org_id, id),
  unique (tenancy_id, version)
);
create unique index tenant_links_one_active on public.tenant_links (tenancy_id) where revoked_at is null;

revoke all on public.tenant_links from anon, authenticated;
grant select on public.tenant_links to authenticated;
alter table public.tenant_links enable row level security;
alter table public.tenant_links force row level security;
create policy tenant_links_select on public.tenant_links for select to authenticated
  using (public.auth_is_owner(org_id));

-- ---------------------------------------------------------------------------
-- Owner: get (or create) the tenant's link token; revoke it.
-- ---------------------------------------------------------------------------
create or replace function public.link_token_for(p_org_id uuid, p_tenancy_id uuid, p_version integer)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select rtrim(translate(encode(extensions.hmac(
           convert_to(p_tenancy_id::text || ':' || p_version::text, 'UTF8'), s.link_key, 'sha256'),
           'base64'), '+/', '-_'), '=')
  from public.org_secrets s where s.org_id = p_org_id;
$$;

create or replace function public.tenant_link_token(p_tenancy_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
  v_link public.tenant_links;
  v_version integer;
  v_token text;
begin
  insert into public.org_secrets (org_id) values (v.org_id) on conflict do nothing;
  select * into v_link from public.tenant_links where tenancy_id = v.id and revoked_at is null;
  if v_link.id is not null then
    return public.link_token_for(v.org_id, v.id, v_link.version);
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.tenant_links where tenancy_id = v.id;
  v_token := public.link_token_for(v.org_id, v.id, v_version);
  insert into public.tenant_links (org_id, tenancy_id, version, token_hash, created_by)
  values (v.org_id, v.id, v_version, extensions.digest(v_token, 'sha256'), auth.uid());
  perform public.write_audit(v.org_id, 'tenant_link.created', 'tenancies', v.id);
  return v_token;
end;
$$;

create or replace function public.revoke_tenant_link(p_tenancy_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_owner(p_tenancy_id);
begin
  update public.tenant_links set revoked_at = now() where tenancy_id = v.id and revoked_at is null;
  perform public.write_audit(v.org_id, 'tenant_link.revoked', 'tenancies', v.id);
end;
$$;

create or replace function public.note_reminders(p_tenancy_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v public.tenancies;
begin
  foreach v_id in array coalesce(p_tenancy_ids, '{}') loop
    v := public.tenancy_for_owner(v_id);
    perform public.write_audit(v.org_id, 'reminder.prepared', 'tenancies', v.id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tenant (anon): resolve a token to one tenancy.
-- ---------------------------------------------------------------------------
create or replace function public.tenancy_for_token(p_token text)
returns public.tenancies
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.tenancies;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select t.* into v
  from public.tenant_links l
  join public.tenancies t on t.id = l.tenancy_id
  where l.token_hash = extensions.digest(p_token, 'sha256')
    and l.revoked_at is null
    and t.status <> 'cancelled';
  return v;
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
    'due', greatest(v_billed - v_paid, 0),
    'advance', greatest(v_paid - v_billed, 0),
    'oldest_due', (select min(due_date) from public.invoice_balances where tenancy_id = v.id and outstanding > 0),
    'upi', (
      select case when s.upi_id is null then null
                  else jsonb_build_object('id', s.upi_id, 'payee', coalesce(s.payee_name, (select name from public.organizations where id = v.org_id))) end
      from public.property_settings s where s.property_id = v.property_id),
    'bills', coalesce((
      select jsonb_agg(x order by x.due_date desc)
      from (
        select ib.id, ib.kind, ib.period_from, ib.period_to, ib.due_date, ib.total, ib.outstanding,
               (select coalesce(jsonb_agg(jsonb_build_object(
                         'description', l.description, 'amount', l.amount,
                         'cancelled', exists (select 1 from public.invoice_lines c where c.cancels_line_id = l.id))
                       order by l.created_at), '[]'::jsonb)
                from public.invoice_lines l where l.invoice_id = ib.id) as lines
        from public.invoice_balances ib where ib.tenancy_id = v.id
        order by ib.due_date desc limit 6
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

create or replace function public.tenant_submit_payment(p_token text, p_amount bigint, p_upi_ref text, p_paid_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.tenancies := public.tenancy_for_token(p_token);
  v_ref text := nullif(upper(regexp_replace(coalesce(p_upi_ref, ''), '\s', '', 'g')), '');
  v_id uuid;
begin
  if v.id is null then
    raise exception 'This link no longer works. Ask your PG for a new one.' using errcode = 'P0002';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then
    raise exception 'Enter the amount you paid' using errcode = '22023';
  end if;
  if v_ref is null or v_ref !~ '^[A-Z0-9]{6,35}$' then
    raise exception 'Enter the UPI reference number (usually 12 digits)' using errcode = '22023';
  end if;
  if p_paid_on is null or p_paid_on > public.today_ist() or p_paid_on < public.today_ist() - 60 then
    raise exception 'Pick the day you paid' using errcode = '22023';
  end if;
  if (select count(*) from public.payments where tenancy_id = v.id and status = 'pending' and recorded_role = 'tenant') >= 3 then
    raise exception 'You already have 3 payments waiting. Your PG will check them soon.' using errcode = '22023';
  end if;
  begin
    insert into public.payments (org_id, property_id, tenancy_id, amount, method, upi_ref, paid_on, recorded_role)
    values (v.org_id, v.property_id, v.id, p_amount, 'upi', v_ref, p_paid_on, 'tenant')
    returning id into v_id;
  exception when unique_violation then
    raise exception 'This UPI reference number is already recorded' using errcode = '23505';
  end;
  perform public.write_audit(v.org_id, 'payment.submitted', 'payments', v_id);
  return v_id;
end;
$$;

revoke execute on function public.link_token_for(uuid, uuid, integer) from public, anon, authenticated;
revoke execute on function public.tenancy_for_token(text) from public, anon, authenticated;
revoke execute on function public.tenant_link_token(uuid) from public, anon;
revoke execute on function public.revoke_tenant_link(uuid) from public, anon;
revoke execute on function public.note_reminders(uuid[]) from public, anon;
revoke execute on function public.tenant_view(text) from public;
revoke execute on function public.tenant_submit_payment(text, bigint, text, date) from public;
grant execute on function public.tenant_link_token(uuid) to authenticated;
grant execute on function public.revoke_tenant_link(uuid) to authenticated;
grant execute on function public.note_reminders(uuid[]) to authenticated;
grant execute on function public.tenant_view(text) to anon, authenticated;
grant execute on function public.tenant_submit_payment(text, bigint, text, date) to anon, authenticated;
