-- WhatsApp task 12: the founder page. Spec: docs/specs/2026-12-26-wa-task-12-founder-page/spec.md
-- Founders are added by hand (docs/setup/whatsapp.md), never in the app.
create table public.founders (
  user_id  uuid primary key references auth.users (id),
  added_at timestamptz not null default now()
);
-- What founders opened or changed. Insert-only.
create table public.founder_log (
  id          uuid primary key default public.uuid_v7(),
  founder_id  uuid not null references auth.users (id),
  action      text not null check (action in ('read_not_understood', 'try_again', 'switch')),
  property_id uuid references public.properties (id),
  message_id  uuid,
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index founder_log_time_idx on public.founder_log (created_at desc);
alter table public.founders enable row level security;
alter table public.founders force row level security;
alter table public.founder_log enable row level security;
alter table public.founder_log force row level security;
revoke all on public.founders, public.founder_log from anon, authenticated;
create index wa_messages_created_idx on public.wa_messages (created_at);

create function public.require_founder() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.founders where user_id = auth.uid()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end;
$$;

-- What went wrong in the last 30 days: messages we sent, and messages we couldn't answer (type
-- 'answer'). Not: dealt with first, stopped by the person, or delivered in the end.
create function public.wa_failures()
returns table (id uuid, at timestamptz, property_id uuid, type text, to_role text, error text, tries integer, email text, can_retry boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.created_at, m.property_id, m.template,
    case when m.tenancy_id is not null then 'resident' else coalesce(
      (select a.role::text from public.wa_identities i join public.wa_pg_access a on a.user_id = i.user_id
       where i.id = m.identity_id and a.property_id = m.property_id),
      case when m.template in ('complaint_new', 'cash_sent_back') then 'warden' else 'owner' end) end,
    coalesce(m.error, 'limit'), m.attempts::integer,
    case when m.send_status = 'emailed' then 'sent' when m.send_status in ('email', 'emailing') then 'waiting'
         when m.emailed_at is not null then 'failed' else 'none' end,
    m.send_status in ('queued', 'unclear', 'email', 'emailed')
  from public.wa_messages m
  where m.kind = 'alert' and m.created_at > now() - interval '30 days'
    and (m.send_status in ('email', 'emailing', 'emailed')
         or (m.error is not null and m.send_status in ('queued', 'reserved', 'unclear')))
  union all
  select m.id, m.created_at, m.property_id, 'answer',
    case when m.tenancy_id is not null then 'resident' else coalesce(m.outcome ->> 'role', 'unknown') end,
    coalesce(m.error, r.error, 'unsure'), m.attempts::integer, 'none',
    m.created_at > now() - interval '24 hours' and coalesce(r.send_status, 'failed') = 'failed'
  from public.wa_messages m
  left join public.wa_messages r on r.reply_to = m.id and r.direction = 'out'
  where m.direction = 'in' and m.created_at > now() - interval '30 days'
    and (m.work_status = 'failed' or (m.work_status = 'done' and r.send_status = 'failed'));
$$;
revoke all on function public.require_founder(), public.wa_failures() from public, anon, authenticated;

-- The top of the page, and the two switches for all PGs.
create function public.founder_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  g public.wa_settings;
begin
  perform public.require_founder();
  select * into g from public.wa_settings;
  return jsonb_build_object(
    -- Since when something that should have gone is waiting.
    'waiting_since', (select min(w.since) from (
      select min(created_at) as since from public.wa_messages where work_status in ('waiting', 'working')
      union all
      select min(next_try_at) from public.wa_messages
      where kind = 'alert' and send_status in ('queued', 'reserved', 'unclear', 'email', 'emailing')
        and next_try_at <= now() and public.wa_open_hours(now())) w),
    'failed_today', (select count(*) from public.wa_failures() f where (f.at at time zone 'Asia/Kolkata')::date = public.today_ist()),
    'people', (select count(distinct wa_id) from public.wa_messages where place_at > now() - interval '24 hours'),
    'people_limit', g.people_limit,
    'emails', (select count(*) from public.wa_messages where emailed_at >= (public.today_ist()::timestamp at time zone 'Asia/Kolkata')),
    'emails_limit', g.emails_a_day,
    'email_on', g.email_on, 'assistant_on', g.assistant_on, 'messages_on', g.messages_on);
end;
$$;

create function public.founder_failed(p_pg text, p_day date, p_type text, p_page integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c_page constant integer := 25;
begin
  perform public.require_founder();
  return (
    with f as (
      select x.*, p.name as pg, p.city from public.wa_failures() x left join public.properties p on p.id = x.property_id
      where (coalesce(btrim(p_pg), '') = '' or position(lower(btrim(p_pg)) in lower(p.name)) > 0)
        and (p_day is null or (x.at at time zone 'Asia/Kolkata')::date = p_day)
        and (coalesce(p_type, '') = '' or x.type = p_type)
    )
    select jsonb_build_object('count', (select count(*) from f), 'rows', coalesce((
      select jsonb_agg(to_jsonb(r) - 'property_id' order by r.at desc, r.id) from (
        select * from f order by at desc, id limit c_page offset (least(greatest(coalesce(p_page, 1), 1), 10000) - 1) * c_page) r), '[]'::jsonb)));
end;
$$;

-- Back into the same queue, now. 'gone': delivered, dealt with, or never a failure.
create function public.founder_try_again(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m public.wa_messages;
  v_out text := 'queued';
begin
  perform public.require_founder();
  select * into m from public.wa_messages where id = p_id for update;
  if m.kind = 'alert' then
    if m.send_status in ('reserved', 'emailing') then
      return 'busy';
    elsif not exists (select 1 from public.wa_failures() f where f.id = p_id)
       or starts_with(m.dedupe_key, m.template || ':' || public.wa_event(m.template, m.about_id) || ':') is not true then
      return 'gone';
    end if;
    update public.wa_messages set send_status = 'queued', next_try_at = now(), updated_at = now() where id = p_id;
  else
    if not exists (select 1 from public.wa_failures() f where f.id = p_id) then
      return 'gone';
    elsif not (select f.can_retry from public.wa_failures() f where f.id = p_id) then
      return 'late';
    end if;
    update public.wa_messages set work_status = 'waiting', attempts = 0, next_try_at = now(), updated_at = now() where id = p_id;
  end if;
  insert into public.founder_log (founder_id, action, property_id, message_id) values (auth.uid(), 'try_again', m.property_id, m.id);
  return v_out;
end;
$$;

-- What owners and wardens typed that we didn't understand, alike ones together. Phone numbers are
-- hidden. Each time this is opened it is recorded.
create function public.founder_not_understood() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_founder();
  insert into public.founder_log (founder_id, action) values (auth.uid(), 'read_not_understood');
  return coalesce((
    select jsonb_agg(jsonb_build_object('text', x.body, 'times', x.times, 'pg', x.pg, 'role', x.role, 'at', x.created_at) order by x.created_at desc)
    from (
      select * from (
        select t.*, count(*) over (partition by t.alike) as times,
               row_number() over (partition by t.alike order by t.created_at desc, t.id) as n
        from (
          select m.id, m.created_at, p.name as pg, m.outcome ->> 'role' as role,
            regexp_replace(left(m.body, 300), '\+?\d([\s().-]*\d){7,}', '(number hidden)', 'g') as body,
            btrim(regexp_replace(regexp_replace(lower(m.body), '\d+', '0', 'g'), '[[:punct:][:space:]]+', ' ', 'g')) as alike
          from public.wa_messages m join public.properties p on p.id = m.property_id
          where m.direction = 'in' and m.kind = 'text' and m.work_status = 'done' and m.matched_as is null
            and m.outcome ->> 'result' = 'known' and btrim(m.body) <> '' and m.created_at > now() - interval '90 days'
        ) t) y
      where y.n = 1 order by y.created_at desc limit 100) x), '[]'::jsonb);
end;
$$;

create function public.founder_pgs(p_search text, p_page integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c_page constant integer := 25;
begin
  perform public.require_founder();
  return (
    with f as (
      select p.id, p.name, p.city, coalesce(s.whatsapp_assistant, false) as answers,
        coalesce(s.whatsapp_actions, false) as actions, coalesce(s.whatsapp_messages, false) as messages
      from public.properties p left join public.property_settings s on s.property_id = p.id
      where p.live_at is not null and (coalesce(btrim(p_search), '') = '' or position(lower(btrim(p_search)) in lower(p.name)) > 0)
    ), page as (
      select * from f order by (answers or actions or messages) desc, lower(name), id
      limit c_page offset (least(greatest(coalesce(p_page, 1), 1), 10000) - 1) * c_page
    ), failed as materialized (
      select x.property_id, count(*) as n from public.wa_failures() x group by 1
    )
    select jsonb_build_object('count', (select count(*) from f), 'rows', coalesce((
      select jsonb_agg(to_jsonb(g) || jsonb_build_object(
        'owner', public.wa_seat_state(g.id, 'owner'), 'warden', public.wa_seat_state(g.id, 'warden'),
        'failed', coalesce((select x.n from failed x where x.property_id = g.id), 0)) || c.counts
        order by (g.answers or g.actions or g.messages) desc, lower(g.name), g.id)
      from page g cross join lateral (
        select jsonb_build_object(
          'in_7', count(*) filter (where m.direction = 'in' and m.created_at > now() - interval '7 days'),
          'out_7', count(*) filter (where m.send_status in ('sent', 'delivered', 'read') and m.created_at > now() - interval '7 days'),
          'in_30', count(*) filter (where m.direction = 'in'),
          'out_30', count(*) filter (where m.send_status in ('sent', 'delivered', 'read'))) as counts
        from public.wa_messages m where m.property_id = g.id and m.created_at > now() - interval '30 days') c), '[]'::jsonb)));
end;
$$;

create function public.wa_seat_state(p_property_id uuid, p_role public.membership_role) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when i.wa_id is not null then 'connected' else 'chosen' end
    from public.wa_pg_access a left join public.wa_identities i on i.user_id = a.user_id
    where a.property_id = p_property_id and a.role = p_role), 'none');
$$;
revoke all on function public.wa_seat_state(uuid, public.membership_role) from public, anon, authenticated;

-- One PG: 'answers', 'actions', 'messages'. All PGs (no PG given): 'assistant', 'messages'.
create function public.founder_switch(p_property_id uuid, p_part text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  perform public.require_founder();
  if p_on is null or p_part is null
     or p_part not in ('answers', 'actions', 'messages', 'assistant') or (p_property_id is null and p_part not in ('assistant', 'messages'))
     or (p_property_id is not null and p_part = 'assistant') then
    raise exception 'Unknown switch' using errcode = '22023';
  end if;
  if p_property_id is null then
    update public.wa_settings
    set assistant_on = case when p_part = 'assistant' then p_on else assistant_on end,
        messages_on  = case when p_part = 'messages'  then p_on else messages_on end
    where id;   -- the API refuses an update without a where
  else
    select org_id into v_org from public.properties where id = p_property_id;
    if v_org is null then
      raise exception 'PG not found' using errcode = 'P0002';
    end if;
    insert into public.property_settings (property_id, org_id) values (p_property_id, v_org) on conflict (property_id) do nothing;
    update public.property_settings
    set whatsapp_assistant = case when p_part = 'answers'  then p_on else whatsapp_assistant end,
        whatsapp_actions   = case when p_part = 'actions'  then p_on else whatsapp_actions end,
        whatsapp_messages  = case when p_part = 'messages' then p_on else whatsapp_messages end
    where property_id = p_property_id;
  end if;
  insert into public.founder_log (founder_id, action, property_id, details)
  values (auth.uid(), 'switch', p_property_id, jsonb_build_object('part', p_part, 'on', p_on));
end;
$$;

revoke all on function public.founder_overview(), public.founder_failed(text, date, text, integer),
  public.founder_try_again(uuid), public.founder_not_understood(), public.founder_pgs(text, integer),
  public.founder_switch(uuid, text, boolean) from public, anon;
grant execute on function public.founder_overview(), public.founder_failed(text, date, text, integer),
  public.founder_try_again(uuid), public.founder_not_understood(), public.founder_pgs(text, integer),
  public.founder_switch(uuid, text, boolean) to authenticated;
