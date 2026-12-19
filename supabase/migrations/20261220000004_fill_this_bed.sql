-- Fill this bed (roadmap 1.10). Spec: docs/specs/2026-12-20-fill-this-bed/spec.md

create table public.bed_alerts (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  bed_id       uuid not null references public.beds (id),
  opens_on     date not null,
  enquiry_id   uuid not null references public.enquiries (id),
  sent_by      uuid not null references auth.users (id),
  sent_at      timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id),
  unique (bed_id, opens_on, enquiry_id)
);
create index bed_alerts_property_idx on public.bed_alerts (org_id, property_id);

create table public.referral_asks (
  id           uuid primary key default public.uuid_v7(),
  org_id       uuid not null,
  property_id  uuid not null,
  bed_id       uuid not null references public.beds (id),
  opens_on     date not null,
  reward       bigint not null check (reward >= 0 and reward % 100 = 0 and reward <= 1000000),
  asked_by     uuid not null references auth.users (id),
  asked_at     timestamptz not null default now(),
  foreign key (org_id, property_id) references public.properties (org_id, id)
);
create index referral_asks_property_idx on public.referral_asks (org_id, property_id);

revoke all on public.bed_alerts, public.referral_asks from anon, authenticated;
grant select on public.bed_alerts, public.referral_asks to authenticated;  -- insert-only logs, via functions
alter table public.bed_alerts enable row level security;
alter table public.bed_alerts force row level security;
alter table public.referral_asks enable row level security;
alter table public.referral_asks force row level security;
create policy bed_alerts_select on public.bed_alerts for select to authenticated
  using (public.auth_is_owner(org_id));
create policy referral_asks_select on public.referral_asks for select to authenticated
  using (public.auth_is_owner(org_id));

-- The bed's opening: the day after the current stay's last day, if that is set and ahead.
create or replace function public.bed_opens_on(p_bed_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select upper(a.period)
  from public.bed_assignments a
  where a.bed_id = p_bed_id and a.status <> 'cancelled'
    and a.period @> public.today_ist()
    and not upper_inf(a.period)
    and not exists (select 1 from public.bed_assignments n
                    where n.bed_id = p_bed_id and n.status <> 'cancelled'
                      and lower(n.period) >= upper(a.period))
  limit 1;
$$;

create or replace function public.owner_bed(p_bed_id uuid)
returns public.beds
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.beds;
begin
  select * into v from public.beds where id = p_bed_id;
  if v.id is null or not public.auth_is_owner(v.org_id) then
    raise exception 'Bed not found' using errcode = 'P0002';
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Owner: what Fill this bed shows.
-- ---------------------------------------------------------------------------
create or replace function public.fill_bed_view(p_bed_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.beds := public.owner_bed(p_bed_id);
  v_opens date := public.bed_opens_on(p_bed_id);
  v_beds int;
begin
  if v_opens is null then
    return jsonb_build_object('opening', false);
  end if;
  select count(*)::int into v_beds from public.beds where room_id = v.room_id;
  return jsonb_build_object(
    'opening', true,
    'room', (select name from public.rooms where id = v.room_id),
    'bed', v.label,
    'beds', v_beds,
    'opens_on', v_opens,
    'rent', (select rent from public.standard_rents where property_id = v.property_id and beds_per_room = v_beds),
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'name', e.full_name, 'phone', e.phone, 'beds', e.beds_per_room,
               'move_in_month', e.move_in_month,
               'sent_at', (select max(sent_at) from public.bed_alerts b
                           where b.enquiry_id = e.id and b.bed_id = v.id and b.opens_on = v_opens))
             order by e.created_at desc)
      from public.enquiries e
      where e.property_id = v.property_id and e.whatsapp_opt_in
        and e.status not in ('moved_in', 'closed')
        and (e.beds_per_room is null or e.beds_per_room = v_beds)
        and e.created_at > now() - interval '90 days'
    ), '[]'::jsonb),
    'asks', coalesce((
      select jsonb_agg(jsonb_build_object('reward', r.reward, 'asked_at', r.asked_at) order by r.asked_at desc)
      from public.referral_asks r where r.bed_id = v.id and r.opens_on = v_opens
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.note_bed_alert(p_bed_id uuid, p_enquiry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.beds := public.owner_bed(p_bed_id);
  v_opens date := public.bed_opens_on(p_bed_id);
begin
  if v_opens is null then
    raise exception 'This bed is not opening' using errcode = '22023';
  end if;
  if not exists (select 1 from public.enquiries
                 where id = p_enquiry_id and property_id = v.property_id and whatsapp_opt_in) then
    raise exception 'Only people who asked for bed alerts can be messaged' using errcode = '22023';
  end if;
  insert into public.bed_alerts (org_id, property_id, bed_id, opens_on, enquiry_id, sent_by)
  values (v.org_id, v.property_id, v.id, v_opens, p_enquiry_id, auth.uid())
  on conflict (bed_id, opens_on, enquiry_id) do nothing;
end;
$$;

create or replace function public.note_referral_ask(p_bed_id uuid, p_reward bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.beds := public.owner_bed(p_bed_id);
  v_opens date := public.bed_opens_on(p_bed_id);
begin
  if v_opens is null then
    raise exception 'This bed is not opening' using errcode = '22023';
  end if;
  if p_reward is null or p_reward < 0 or p_reward % 100 <> 0 or p_reward > 1000000 then
    raise exception 'Pick a reward' using errcode = '22023';
  end if;
  insert into public.referral_asks (org_id, property_id, bed_id, opens_on, reward, asked_by)
  values (v.org_id, v.property_id, v.id, v_opens, p_reward, auth.uid());
end;
$$;

revoke execute on function public.bed_opens_on(uuid) from public, anon, authenticated;
revoke execute on function public.owner_bed(uuid) from public, anon, authenticated;
revoke execute on function public.fill_bed_view(uuid) from public, anon;
revoke execute on function public.note_bed_alert(uuid, uuid) from public, anon;
revoke execute on function public.note_referral_ask(uuid, bigint) from public, anon;
grant execute on function public.fill_bed_view(uuid) to authenticated;
grant execute on function public.note_bed_alert(uuid, uuid) to authenticated;
grant execute on function public.note_referral_ask(uuid, bigint) to authenticated;
