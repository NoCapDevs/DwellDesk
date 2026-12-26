-- WhatsApp task 13: a limit per person, and emails to founders when something is wrong.
-- Spec: docs/specs/2026-12-26-wa-task-13-load-security/spec.md
alter table public.wa_settings
  add column messages_a_minute  integer not null default 20  check (messages_a_minute > 0),   -- from one person
  add column warn_failures      integer not null default 5   check (warn_failures > 0),       -- in 15 minutes
  add column warn_wait_minutes  integer not null default 2   check (warn_wait_minutes > 0),   -- for a reply
  add column warn_typed         integer not null default 200 check (warn_typed > 0),          -- by one PG in a day
  add column warn_per_resident  integer not null default 5   check (warn_per_resident > 0);   -- automatic, in a day

-- What founders were emailed about.
create table public.wa_warnings (
  id         uuid primary key default public.uuid_v7(),
  kind       text not null check (kind in ('failures', 'waiting', 'typed', 'automatic')),
  amount     integer not null,             -- how many, or minutes for 'waiting'
  pg_ids     uuid[] not null default '{}', -- the PGs over the limit, the furthest over first
  created_at timestamptz not null default now(),
  try_at     timestamptz not null default now(),
  sent_at    timestamptz
);
create index wa_warnings_time_idx on public.wa_warnings (created_at);
alter table public.wa_warnings enable row level security;
alter table public.wa_warnings force row level security;
revoke all on public.wa_warnings from anon, authenticated;

-- As before, with the limit for one person: over it, one reply asks them to wait and the rest is only saved.
-- STOP still counts: wa_inbound has already applied it.
CREATE OR REPLACE FUNCTION public.wa_receive(p_key text, p_messages jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m record;
  v_result jsonb;
  n integer := 0;
  v_max integer := (select messages_a_minute from public.wa_settings);
  v_told boolean;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_messages is null or jsonb_typeof(p_messages) <> 'array' or jsonb_array_length(p_messages) > 1000 then
    raise exception 'Bad messages' using errcode = '22023';
  end if;
  -- By phone, then as sent: two deliveries at once then take the phone locks in the same order.
  for m in
    select x ->> 'from' as wa_id, x ->> 'id' as id, x ->> 'kind' as kind, x ->> 'body' as body
    from jsonb_array_elements(p_messages) with ordinality e(x, ord)
    order by x ->> 'from', ord
  loop
    -- One unreadable message must not make Meta resend the others for days.
    continue when coalesce(m.wa_id, '') !~ '^[1-9][0-9]{7,14}$'
      or length(coalesce(m.id, '')) not between 1 and 200
      or coalesce(m.kind, '') not in ('text', 'button', 'other');
    v_result := public.wa_inbound(p_key, m.wa_id, m.id, m.kind, coalesce(m.body, ''));
    continue when v_result ->> 'result' = 'duplicate';
    if (select count(*) from public.wa_messages
        where wa_id = m.wa_id and direction = 'in' and created_at > now() - interval '1 minute') > v_max then
      v_told := exists (select 1 from public.wa_messages
        where wa_id = m.wa_id and direction = 'in' and created_at > now() - interval '1 minute' and outcome ->> 'result' = 'slow');
      v_result := jsonb_build_object('result', case when v_told then 'limited' else 'slow' end);
    end if;
    update public.wa_messages
    set work_status = case when v_result ->> 'result' = 'limited' then 'done' else 'waiting' end, outcome = v_result, next_try_at = now()
    where wa_message_id = m.id;
    n := n + 1;
  end loop;
  return n;
end;
$function$
;

-- Waiting to be emailed: for an hour, then it is old news. None without a mailbox.
create function public.wa_warnings_due() returns setof public.wa_warnings
language sql stable security definer set search_path = '' as $$
  select w.* from public.wa_warnings w
  where w.sent_at is null and w.try_at <= now() and w.created_at > now() - interval '1 hour'
    and (select g.email_on from public.wa_settings g);
$$;

-- As before, and a founder email waiting also wakes the app, at any hour.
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
$function$
;

-- Each minute: is something wrong? At most one warning an hour of each kind; a PG over a daily limit is
-- reported once that day.
create function public.wa_watch() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  g public.wa_settings;
  v_day timestamptz := public.today_ist()::timestamp at time zone 'Asia/Kolkata';
  v_n integer;
  v_pgs uuid[];
  v_out integer := 0;
begin
  select * into g from public.wa_settings;

  if not exists (select 1 from public.wa_warnings where kind = 'failures' and created_at > now() - interval '1 hour') then
    select count(*) into v_n from public.wa_messages
    where updated_at > now() - interval '15 minutes' and created_at > now() - interval '30 days'
      and error is not null and error <> 'stopped' and error <> 'no_access'
      and (work_status = 'failed' or (kind = 'alert' and send_status in ('queued', 'unclear', 'email', 'emailing', 'emailed')));
    if v_n >= g.warn_failures then
      insert into public.wa_warnings (kind, amount) values ('failures', v_n);
      v_out := v_out + 1;
    end if;
  end if;

  if not exists (select 1 from public.wa_warnings where kind = 'waiting' and created_at > now() - interval '1 hour') then
    select floor(extract(epoch from now() - min(created_at)) / 60) into v_n from public.wa_messages where work_status in ('waiting', 'working');
    if v_n >= g.warn_wait_minutes then
      insert into public.wa_warnings (kind, amount) values ('waiting', v_n);
      v_out := v_out + 1;
    end if;
  end if;

  if not exists (select 1 from public.wa_warnings where kind = 'typed' and created_at > now() - interval '1 hour') then
    select max(x.n), array_agg(x.property_id order by x.n desc, x.property_id) into v_n, v_pgs from (
      select m.property_id, count(*) as n from public.wa_messages m
      where m.direction = 'in' and m.kind = 'text' and m.property_id is not null and m.created_at >= v_day
      group by 1 having count(*) > g.warn_typed) x
    where not exists (select 1 from public.wa_warnings w where w.kind = 'typed' and w.created_at >= v_day and x.property_id = any (w.pg_ids));
    if v_n is not null then
      insert into public.wa_warnings (kind, amount, pg_ids) values ('typed', v_n, v_pgs);
      v_out := v_out + 1;
    end if;
  end if;

  -- A PG with fewer than 10 residents counts as 10, or its first few residents would set this off.
  if not exists (select 1 from public.wa_warnings where kind = 'automatic' and created_at > now() - interval '1 hour') then
    select max(x.n), array_agg(x.property_id order by x.n desc, x.property_id) into v_n, v_pgs from (
      select m.property_id, count(*) as n from public.wa_messages m
      where m.kind = 'alert' and m.send_status in ('sent', 'delivered', 'read') and m.created_at >= v_day
      group by 1 having count(*) > 10 * g.warn_per_resident) x
    where x.n > g.warn_per_resident * (select count(*) from public.tenancies t where t.property_id = x.property_id and t.status = 'active')
      and not exists (select 1 from public.wa_warnings w where w.kind = 'automatic' and w.created_at >= v_day and x.property_id = any (w.pg_ids));
    if v_n is not null then
      insert into public.wa_warnings (kind, amount, pg_ids) values ('automatic', v_n, v_pgs);
      v_out := v_out + 1;
    end if;
  end if;
  return v_out;
end;
$$;

-- The app takes what is due and emails every founder; not reported back within 5 minutes, it is due again.
create function public.wa_claim_warnings(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_out jsonb;
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  with due as (
    select w.id from public.wa_warnings w where w.id in (select d.id from public.wa_warnings_due() d) for update skip locked
  ), taken as (
    update public.wa_warnings w set try_at = now() + interval '5 minutes' from due where w.id = due.id and w.try_at <= now() returning w.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'amount', t.amount,
    'pg', (select p.name from public.properties p where p.id = t.pg_ids[1]), 'others', greatest(cardinality(t.pg_ids) - 1, 0),
    'to', (select coalesce(jsonb_agg(lower(u.email)), '[]'::jsonb) from public.founders f
           join auth.users u on u.id = f.user_id and u.email_confirmed_at is not null and u.email <> '')) order by t.created_at), '[]'::jsonb)
  into v_out from taken t;
  return v_out;
end;
$$;

create function public.wa_warning_sent(p_key text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.wa_key_ok(p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.wa_warnings set sent_at = now() where id = p_id and sent_at is null;
end;
$$;

revoke all on function public.wa_warnings_due(), public.wa_watch() from public, anon, authenticated;
revoke all on function public.wa_claim_warnings(text), public.wa_warning_sent(text, uuid) from public, authenticated;
grant execute on function public.wa_claim_warnings(text), public.wa_warning_sent(text, uuid) to anon;
create index wa_messages_updated_idx on public.wa_messages (updated_at) where error is not null;
select cron.schedule('wa-watch', '* * * * *', 'select public.wa_watch()');
