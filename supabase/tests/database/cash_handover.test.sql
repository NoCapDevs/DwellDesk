-- Cash handover report (1.13). Spec: docs/specs/2026-12-20-cash-handover/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

select is((select relforcerowsecurity from pg_class where oid = 'public.cash_handovers'::regclass), true, 'RLS forced');

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'owner@h.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d2', 'other@h.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d3', 'warden@h.test', now(), 'authenticated', 'authenticated');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.bed(p_room text, p_label text) returns uuid language sql as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id
  where r.name = p_room and b.label = p_label and b.org_id = current_setting('t.org')::uuid;
$$;
create function pg_temp.items() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('tenancy_id', current_setting('t.t1'), 'amount', 500000, 'paid_on', public.today_ist() - 2),
    jsonb_build_object('tenancy_id', current_setting('t.t2'), 'amount', 300000));
$$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select set_config('t.org', public.create_organization('Sunrise PG')::text, true);
select set_config('t.p1', public.create_property(current_setting('t.org')::uuid, 'Koramangala', 'Bengaluru', null)::text, true);
select set_config('t.p2', public.create_property(current_setting('t.org')::uuid, 'HSR', 'Bengaluru', null)::text, true);
select public.add_rooms_bulk(current_setting('t.p1')::uuid, 'Floor 1', '[{"name":"101","beds":2}]'::jsonb);
select public.add_rooms_bulk(current_setting('t.p2')::uuid, 'Floor 2', '[{"name":"201","beds":1}]'::jsonb);
select set_config('t.t1', public.add_tenant(pg_temp.bed('101', 'A'), 'Asha Rao', '+919800000301', null, '2026-11-01', 900000)::text, true);
select set_config('t.t2', public.add_tenant(pg_temp.bed('101', 'B'), 'Bina Shah', '+919800000302', null, '2026-11-01', 800000)::text, true);
select set_config('t.t3', public.add_tenant(pg_temp.bed('201', 'A'), 'Chitra', '+919800000303', null, '2026-11-01', 700000)::text, true);
set local role postgres;
insert into public.memberships (org_id, user_id, role)
  values (current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000000d3', 'warden');
insert into public.membership_properties (org_id, membership_id, property_id)
  select m.org_id, m.id, current_setting('t.p1')::uuid from public.memberships m
  where m.user_id = '00000000-0000-0000-0000-0000000000d3';

-- ---------- warden ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select throws_ok(format($$ select public.record_cash_handover(%L, public.today_ist(), '[]'::jsonb) $$, current_setting('t.p1')),
  '22023', 'Add at least one payment', 'needs a row');
select throws_ok(format($$ select public.record_cash_handover(%L, public.today_ist(), %L::jsonb) $$, current_setting('t.p1'),
  jsonb_build_array(jsonb_build_object('tenancy_id', current_setting('t.t3'), 'amount', 100000))),
  '22023', 'Pick a resident on every row', 'only residents of this PG');
select throws_ok(format($$ select public.record_cash_handover(%L, public.today_ist(), %L::jsonb) $$, current_setting('t.p1'),
  jsonb_build_array(jsonb_build_object('tenancy_id', current_setting('t.t1'), 'amount', 100050))),
  '22023', 'Enter each amount in whole rupees', 'whole rupees');
select throws_ok(format($$ select public.record_cash_handover(%L, public.today_ist(), %L::jsonb) $$, current_setting('t.p1'),
  jsonb_build_array(jsonb_build_object('tenancy_id', current_setting('t.t1'), 'amount', 100000),
                    jsonb_build_object('tenancy_id', current_setting('t.t1'), 'amount', 200000))),
  '22023', 'A resident is on two rows; put their cash in one', 'one row per resident');
select set_config('t.h', public.record_cash_handover(current_setting('t.p1')::uuid, public.today_ist(), pg_temp.items(), 'Week 3')::text, true);
select is((select count(*)::int from public.payments where handover_id = current_setting('t.h')::uuid and status = 'pending'),
  2, 'one pending cash payment per row');
select is((select paid_on from public.payments where tenancy_id = current_setting('t.t2')::uuid),
  public.today_ist(), 'received on the handover day unless said');
select throws_ok(format($$ select public.confirm_cash_handover(%L) $$, current_setting('t.h')), '42501', null,
  'wardens cannot confirm');
set local role postgres;
select is((select count(*)::int from public.payments where handover_id = current_setting('t.h')::uuid), 2,
  'a failed row leaves nothing behind');

-- ---------- owner ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select throws_ok(format($$ select public.record_cash_handover(%L, public.today_ist(), %L::jsonb) $$, current_setting('t.p1'),
  pg_temp.items()), '22023', 'Owners record cash on the Rent tab', 'owners do not hand over to themselves');
select public.decide_payment((select id from public.payments where tenancy_id = current_setting('t.t2')::uuid), false, 'Not received');
select is(public.confirm_cash_handover(current_setting('t.h')::uuid), 1, 'confirm all confirms what is still waiting');
select is((select array_agg(status::text order by amount) from public.payments where handover_id = current_setting('t.h')::uuid),
  array['rejected', 'confirmed'], 'a rejected row stays rejected');
select is((select count(*)::int from public.audit_log where action = 'cash_handover.confirmed'), 1, 'audited');
set local role postgres;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select is((select count(*)::int from public.cash_handovers), 0, 'other accounts see nothing');
select throws_ok(format($$ select public.confirm_cash_handover(%L) $$, current_setting('t.h')), '42501', null,
  'or confirm it');
set local role postgres;

select * from finish();
rollback;
