-- Local/staging demo data. Never copy prod data here.
-- Demo staff sign in with an emailed code; locally every email lands in Mailpit
-- (http://127.0.0.1:54324):
--   owner  owner@sunrise.test   (+91 99999 00001 once phone sign-in is back)
--   warden warden@sunrise.test  (+91 99999 00002), Koramangala only
--   founder founder@dwelldesk.test, no PG: opens /founders
-- Demo org: 2 properties, 60 beds.

-- Supabase Auth expects these token columns to be '' rather than NULL.
insert into auth.users (
  id, instance_id, phone, email, aud, role, phone_confirmed_at, email_confirmed_at,
  created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data,
  confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
  email_change, phone_change, phone_change_token, reauthentication_token
)
select id, '00000000-0000-0000-0000-000000000000', phone, email, 'authenticated', 'authenticated',
  now(), now(), now(), now(),
  '{"provider": "email", "providers": ["email", "phone"]}'::jsonb, '{}'::jsonb,
  '', '', '', '', '', '', '', ''
from (values
  ('11111111-1111-7111-8111-111111111111'::uuid, '919999900001', 'owner@sunrise.test'),
  ('22222222-2222-7222-8222-222222222222'::uuid, '919999900002', 'warden@sunrise.test'),
  ('55555555-5555-7555-8555-555555555555'::uuid, '919999900003', 'founder@dwelldesk.test')
) as u(id, phone, email)
on conflict (id) do nothing;

insert into public.founders (user_id) values ('55555555-5555-7555-8555-555555555555') on conflict do nothing;

update public.profiles set full_name = 'Demo Owner' where id = '11111111-1111-7111-8111-111111111111';
update public.profiles set full_name = 'Ramesh (Warden)' where id = '22222222-2222-7222-8222-222222222222';

insert into public.organizations (id, name, created_by)
values ('33333333-3333-7333-8333-333333333333', 'Sunrise PG', '11111111-1111-7111-8111-111111111111')
on conflict do nothing;

-- Both have used DwellDesk before: no first-sign-in welcome.
insert into public.memberships (org_id, user_id, role, added_by, welcomed_at) values
  ('33333333-3333-7333-8333-333333333333', '11111111-1111-7111-8111-111111111111', 'owner', null, now()),
  ('33333333-3333-7333-8333-333333333333', '22222222-2222-7222-8222-222222222222', 'warden',
   '11111111-1111-7111-8111-111111111111', now())
on conflict do nothing;

-- Both PGs are past setup and live.
insert into public.properties (id, org_id, name, city, address, pg_type, setup_step, live_at) values
  ('44444444-4444-7444-8444-444444444441', '33333333-3333-7333-8333-333333333333',
   'Sunrise Koramangala', 'Bengaluru', '5th Block, Koramangala', 'boys', 5, now()),
  ('44444444-4444-7444-8444-444444444442', '33333333-3333-7333-8333-333333333333',
   'Sunrise HSR', 'Bengaluru', 'Sector 2, HSR Layout', 'coliving', 5, now())
on conflict do nothing;

insert into public.property_settings (property_id, org_id, upi_id, payee_name, billing_mode, due_day,
  notice_days, lock_in_months, late_fee_kind, late_fee_amount, late_fee_grace_days)
values
  ('44444444-4444-7444-8444-444444444441', '33333333-3333-7333-8333-333333333333',
   'sunrisepg@okhdfc', 'Sunrise PG', 'calendar', 5, 30, 3, 'flat', 20000, 3),
  ('44444444-4444-7444-8444-444444444442', '33333333-3333-7333-8333-333333333333',
   'sunrisepg@okhdfc', 'Sunrise PG', 'calendar', 5, 30, 3, 'none', 0, 0)
on conflict do nothing;

-- Standard rent per bed in a 2-share room: ₹9,000.
insert into public.standard_rents (org_id, property_id, beds_per_room, rent)
select org_id, id, 2, 900000 from public.properties
where id in ('44444444-4444-7444-8444-444444444441', '44444444-4444-7444-8444-444444444442')
on conflict do nothing;

insert into public.membership_properties (org_id, membership_id, property_id)
select m.org_id, m.id, '44444444-4444-7444-8444-444444444441'
from public.memberships m
where m.user_id = '22222222-2222-7222-8222-222222222222'
on conflict do nothing;

-- 3 floors × 5 rooms × 2 beds = 30 beds per property.
insert into public.floors (org_id, property_id, name, sort)
select '33333333-3333-7333-8333-333333333333', p.id, 'Floor ' || f, f
from (values ('44444444-4444-7444-8444-444444444441'::uuid), ('44444444-4444-7444-8444-444444444442'::uuid)) as p(id)
cross join generate_series(1, 3) as f
on conflict do nothing;

insert into public.rooms (org_id, property_id, floor_id, name, sort)
select fl.org_id, fl.property_id, fl.id, (fl.sort * 100 + r)::text, r
from public.floors fl
cross join generate_series(1, 5) as r
where fl.org_id = '33333333-3333-7333-8333-333333333333'
on conflict do nothing;

insert into public.beds (org_id, property_id, room_id, label)
select ro.org_id, ro.property_id, ro.id, l
from public.rooms ro
cross join unnest(array['A', 'B']) as l
where ro.org_id = '33333333-3333-7333-8333-333333333333'
on conflict do nothing;

-- Three demo residents in Sunrise Koramangala (last rooms, so tests that pick the first empty
-- bed are unaffected). Added through add_tenant as the seed owner, like the app does.
select set_config('request.jwt.claims', '{"sub":"11111111-1111-7111-8111-111111111111","role":"authenticated"}', true);
select public.add_tenant(b.id, t.name, t.phone, null, date '2026-11-01', 900000)
from (values ('305', 'A', 'Ravi Menon', '+919000000301'),
             ('305', 'B', 'Sana Qureshi', '+919000000302'),
             ('304', 'A', 'Tara Iyer', '+919000000303')) as t(room, label, name, phone)
join public.rooms r on r.name = t.room and r.property_id = '44444444-4444-7444-8444-444444444441'
join public.beds b on b.room_id = r.id and b.label = t.label
where not exists (select 1 from public.tenants x where x.phone = t.phone);
select set_config('request.jwt.claims', '', true);

-- WhatsApp assistant pilot (1.23): on for Sunrise Koramangala, and the local webhook key.
-- Local only; hosted keys are made by hand (docs/setup/whatsapp.md).
-- The e2e tests send faster than a person can.
update public.wa_settings set messages_a_minute = 1000;
update public.property_settings set whatsapp_assistant = true, whatsapp_actions = true, whatsapp_messages = true
where property_id = '44444444-4444-7444-8444-444444444441';
select vault.create_secret('local-dev-wa-webhook-key-0123456789abcdef', 'wa_webhook_key', 'WhatsApp webhook key (local)')
where not exists (select 1 from vault.secrets where name = 'wa_webhook_key');
-- The local scheduler wakes the app running on this computer (task 2).
select vault.create_secret('http://host.docker.internal:3000/api/wa/work', 'wa_work_url', 'WhatsApp work address (local)')
where not exists (select 1 from vault.secrets where name = 'wa_work_url');
select vault.create_secret('local-dev-wa-work-key-0123456789abcdef', 'wa_work_key', 'WhatsApp work key (local)')
where not exists (select 1 from vault.secrets where name = 'wa_work_key');
