import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { letters, localSql, newPhone, noHorizontalScroll, signIn } from './helpers';

// Supabase sends at most 1,000 rows of a list. Spec: docs/specs/2026-12-27-long-lists/spec.md
const [org, pg, owner, warden] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const email = `long-${letters(10)}@example.test`;

/**
 * A PG with years behind it, of ₹8,000 a month. The amounts are the same on any day of the month:
 * - 1,060 people stayed a month each and left. All paid late and were charged the late fee of ₹200;
 *   the last three of the oldest month never paid.
 * - Asha has 14 bills, of ₹7,001 to ₹7,014, all paid. The newest was paid today.
 * - Four owe this month and were charged their late fee yesterday. "Fee Due" wasn't charged yet.
 * - "Not Late" has three more days to pay. "Month Missing" has no bill for one month long ago.
 * - The warden wrote down cash twice, years ago. The owner never looked at it.
 * - Asha's tap has dripped for 90 days. 120 complaints came after it, and all were fixed.
 * - The 1,060 who left each have an old ID photo that is due for deletion.
 */
const longHistory = `
  insert into auth.users (id, instance_id, email, aud, role, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change_token_current, email_change, phone_change, phone_change_token, reauthentication_token)
  select id, '00000000-0000-0000-0000-000000000000', email, 'authenticated', 'authenticated', now(), now(), now(), '{"provider": "email", "providers": ["email"]}', '{}', '', '', '', '', '', '', '', ''
  from (values ('${owner}'::uuid, '${email}'), ('${warden}', 'warden-of-${email}')) u(id, email);
  update public.profiles set full_name = 'Suresh Kumar' where id = '${warden}';
  insert into public.organizations (id, name, created_by) values ('${org}', 'Long History PG', '${owner}');
  insert into public.memberships (org_id, user_id, role, welcomed_at) values ('${org}', '${owner}', 'owner', now()), ('${org}', '${warden}', 'warden', now());
  insert into public.properties (id, org_id, name, city, pg_type, setup_step, live_at) values ('${pg}', '${org}', 'Long History', 'Pune', 'boys', 5, now());
  insert into public.property_settings (property_id, org_id, billing_mode, due_day, late_fee_kind, late_fee_amount, late_fee_grace_days) values ('${pg}', '${org}', 'calendar', 5, 'flat', 20000, 3)
    on conflict (property_id) do update set billing_mode = 'calendar', due_day = 5, late_fee_kind = 'flat', late_fee_amount = 20000, late_fee_grace_days = 3;
  insert into public.floors (org_id, property_id, name, sort) values ('${org}', '${pg}', 'Floor 1', 1);
  insert into public.rooms (org_id, property_id, floor_id, name, sort) select org_id, property_id, id, (100 + n)::text, n from public.floors, generate_series(1, 14) n where property_id = '${pg}';
  insert into public.beds (org_id, property_id, room_id, label) select org_id, property_id, id, l from public.rooms, unnest(array['A', 'B']) l where property_id = '${pg}';

  create temp table stay as
  with day as (select public.today_ist() as today, date_trunc('month', public.today_ist())::date as month),
  bed as (select b.id, row_number() over (order by r.sort, b.label) as n from public.beds b join public.rooms r on r.id = b.room_id where b.property_id = '${pg}')
  select public.uuid_v7() as id, public.uuid_v7() as tenant, p.*, bed.id as bed_id, day.today, day.month as this_month, (p.last + interval '1 month - 1 day')::date as leaves
  from day cross join lateral (
    select 'Left ' || to_char(n, 'FM0000') as name, n % 20 + 1 as bed, (day.month - make_interval(months => 2 + n / 20))::date as first, (day.month - make_interval(months => 2 + n / 20))::date as last
    from generate_series(0, 1059) n
    union all
    select x.name, x.bed, (day.month - make_interval(months => x.months - 1))::date, day.month
    from (values ('Asha Stayer', 21, 14), ('Late One', 22, 1), ('Late Two', 23, 1), ('Late Three', 24, 1), ('Late Four', 25, 1),
      ('Fee Due', 26, 1), ('Not Late', 27, 1), ('Month Missing', 28, 14)) x(name, bed, months)) p
  join bed on bed.n = p.bed
  order by p.first, p.name;
  insert into public.tenants (id, org_id, full_name, phone, created_by) select tenant, '${org}', name, '+9172' || lpad((row_number() over (order by id))::text, 8, '0'), '${owner}' from stay;
  insert into public.tenancies (id, org_id, property_id, tenant_id, join_date, move_out_date, created_by) select id, '${org}', '${pg}', tenant, first, leaves, '${owner}' from stay;
  insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date, to_date) select '${org}', '${pg}', bed_id, id, first, leaves from stay;
  insert into public.tenancy_terms (org_id, tenancy_id, effective_from, monthly_rent, add_ons, created_by) select '${org}', id, first, 800000, '[]', '${owner}' from stay;

  create temp table bill as
  select public.uuid_v7() as id, s.id as stay, s.name, m::date as month, s.today, s.this_month,
    case when s.name = 'Asha Stayer' then 700000 + 100 * (row_number() over (partition by s.id order by m)) else 800000 end as rent,
    case when s.name like 'Late %' or s.name in ('Fee Due', 'Month Missing') and m = s.this_month then s.today - 10 when s.name = 'Not Late' then s.today + 3 else m::date + 4 end as due,
    case when s.name like 'Left %' then m::date + 8 when s.name like 'Late %' then s.today - 1 end as fee_on,
    case when s.name like 'Left %' and s.name < 'Left 1057' then m::date + 8 when s.name in ('Asha Stayer', 'Month Missing') then case when m = s.this_month then s.today else m::date + 4 end end as paid_on
  from stay s cross join lateral generate_series(s.first::timestamp, s.last::timestamp, interval '1 month') m
  where not (s.name = 'Month Missing' and m = s.this_month - interval '3 months')
  order by m, s.name;
  insert into public.invoices (id, org_id, property_id, tenancy_id, kind, period_from, period_to, due_date, created_by, created_at)
    select id, '${org}', '${pg}', stay, 'rent', month, (month + interval '1 month - 1 day')::date, due, '${owner}', month from bill;
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, created_by, created_at)
    select '${org}', id, stay, 'rent', 'Rent', month, (month + interval '1 month - 1 day')::date, rent, '${owner}', month from bill;
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, from_date, to_date, amount, created_by, created_at)
    select '${org}', id, stay, 'late_fee', 'Late fee', fee_on, fee_on, 20000, '${owner}', fee_on from bill where fee_on is not null order by fee_on;
  insert into public.payments (org_id, property_id, tenancy_id, amount, method, upi_ref, paid_on, status, recorded_by, recorded_role, decided_by, decided_at, created_at)
    select '${org}', '${pg}', stay, rent + case when fee_on is null then 0 else 20000 end, 'upi', (400000000000 + row_number() over (order by id))::text, paid_on, 'confirmed', '${owner}', 'owner', '${owner}', paid_on, paid_on
    from bill where paid_on is not null order by paid_on;
  insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, status, recorded_by, recorded_role, created_at)
    select '${org}', '${pg}', stay, case name when 'Left 1058' then 100000 else 200000 end, 'cash', due, 'pending', '${warden}', 'warden', due from bill where name in ('Left 1058', 'Left 1059');

  insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role, created_at)
    select '${org}', '${pg}', id, 'plumbing', 'Tap drips', 'warden', now() - interval '90 days' from stay where name = 'Asha Stayer';
  insert into public.complaints (org_id, property_id, tenancy_id, category, note, status, raised_by_role, created_at, fixed_at)
    select '${org}', '${pg}', id, 'cleaning', 'Dusty ' || n, 'fixed', 'warden', now() - n * interval '12 hours', now() - n * interval '11 hours' from stay, generate_series(1, 120) n where name = 'Asha Stayer';

  insert into public.id_documents (id, org_id, tenancy_id, doc_type, storage_path, status, uploaded_at)
    select doc, '${org}', id, 'aadhaar', 'org/${org}/ids/' || doc, 'replaced', first from (select public.uuid_v7() as doc, id, first from stay where name like 'Left %') d;
  insert into storage.objects (bucket_id, name) select 'ids', storage_path from public.id_documents where org_id = '${org}';`;

/** Takes the whole account away again: other tests look at every PG. */
const removeIt = `
  set session_replication_role = replica;
  do $$ declare t regclass; begin
    for t in select c.oid::regclass from pg_class c join pg_attribute a on a.attrelid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'org_id' loop
      execute format('delete from %s where org_id = %L', t, '${org}');
    end loop;
  end $$;
  delete from public.organizations where id = '${org}';
  delete from storage.objects where bucket_id = 'ids' and name like 'org/${org}/%';
  set session_replication_role = default;
  delete from auth.users where id in ('${owner}', '${warden}');`;

/** The sum of what "Not paid" lists on the Rent page, in rupees. */
async function owed(page: Page): Promise<number> {
  const people = page.getByRole('region', { name: 'Residents' });
  await people.getByRole('button', { name: /^Not paid/ }).click();
  const rows = await people.getByRole('listitem').allInnerTexts();
  return rows.reduce((n, r) => n + Number(/₹([\d,]+)/.exec(r)![1]!.replaceAll(',', '')), 0);
}

test.beforeAll(() => {
  localSql(longHistory);
});
test.afterAll(() => {
  localSql(removeIt);
});

/** The rows of a download, without the line of headings. */
async function download(page: Page, kind: 'tenants' | 'bills' | 'payments'): Promise<string[][]> {
  const res = await page.request.get(`/owner/export/${kind}`);
  expect(res.status()).toBe(200);
  const lines = (await res.text()).trimEnd().split('\r\n');
  return lines.slice(1).map((l) => l.split(','));
}
/** So many different values: every row is there, and none twice. */
const different = (values: (string | undefined)[]) => new Set(values).size;

test('a PG with over 1,000 bills, payments and late fees: every figure, bill and row is right', async ({
  browser,
}) => {
  const page = await newPhone(browser);
  await signIn(page, email);

  await test.step('home', async () => {
    await expect(page).toHaveURL(/\/owner$/);
    for (const text of [
      '2 earlier entries to check',
      '8 residents are late',
      '₹65,400 overdue · remind them on WhatsApp',
      '1 bill ready to create',
      '₹15,014',
      '1 complaint open over 2 days',
      '1060 ID photos to delete',
    ])
      await expect(page.getByText(text, { exact: true })).toBeVisible();
    await noHorizontalScroll(page);
  });

  const month = (label: string) =>
    page.locator('dt', { hasText: label }).locator('xpath=following-sibling::dd');
  await test.step('Rent, the same as WhatsApp', async () => {
    await page.goto('/owner/rent');
    await expect(month('Collected')).toHaveText('₹15,014');
    await expect(page.getByText('₹65,400 is late, from 8 residents.')).toBeVisible();
    await expect(page.getByText('Suresh · 2 entries')).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Earlier entries' })
        .getByRole('button', { name: 'Approve' }),
    ).toHaveCount(2);
    const people = page.getByRole('region', { name: 'Residents' });
    await people.getByRole('button', { name: 'Not paid 9' }).click();
    const owes = people.getByRole('listitem');
    await expect(owes).toHaveCount(9);
    expect(await owed(page)).toBe(73_400);
    await expect(owes.filter({ hasText: 'Moved out' })).toHaveCount(3);
    await expect(owes.filter({ hasText: 'Late One' })).toContainText('Room 111 · B');
    await noHorizontalScroll(page);

    const web = localSql(`select public.wa_web_figures('${pg}', '${owner}')`);
    expect(JSON.parse(web)).toMatchObject({
      collected: 1501400,
      owed: 7340000,
      owing: 9,
      overdue: 6540000,
      late: 8,
      payments: 2,
      cash: 300000,
      cash_count: 2,
    });
    expect(localSql(`select public.wa_figure_differences('${pg}', '${owner}')`)).toBe('[]');
  });

  await test.step('one resident, from the oldest bill to the newest', async () => {
    // Found by name among everyone; their page has every bill and payment.
    const people = page.getByRole('region', { name: 'Residents' });
    await people.getByRole('button', { name: /^All / }).click();
    await people.getByLabel('Search by name or room').fill('Asha Stayer');
    await people.getByRole('link', { name: /Asha Stayer/ }).click();
    await expect(page.getByRole('heading', { name: 'Asha Stayer' })).toBeVisible();
    // On a bill the amount shows twice: its line and its total.
    for (const [list, times] of [
      ['Bills', 28],
      ['Payments', 14],
    ] as const) {
      const part = page.getByRole('region', { name: list });
      await expect(part.getByText(/^₹7,0(0[1-9]|1[0-4])$/)).toHaveCount(times);
      await expect(part.getByText('₹7,014').first()).toBeVisible();
      await expect(part.getByText('₹7,001').first()).toBeVisible();
    }
    await noHorizontalScroll(page);
    await page.goto('/owner/rent');
  });

  await test.step('only what is missing is billed, and no late fee twice', async () => {
    const fees = () =>
      localSql(`select count(*) || ' on ' || count(distinct invoice_id) || ' bills' from public.invoice_lines
        where org_id = '${org}' and kind = 'late_fee'`);
    expect(fees()).toBe('1064 on 1064 bills');
    await expect(page.getByText('1 bill, ₹8,000 · 1 late fee', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Create bills' }).click();
    await expect(page.getByText('1 bill created')).toBeVisible();
    // The new bill is for a month long ago, so now this resident is late too.
    await expect(page.getByText('1 late fee', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Add late fees' }).click();
    await expect(page.getByRole('button', { name: 'Add late fees' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /late fees|bills/ })).toHaveCount(0);
    await expect.poll(fees).toBe('1066 on 1066 bills');
    await page.goto('/owner/rent');
    expect(await owed(page)).toBe(81_800);
  });

  await test.step('each download has every row once', async () => {
    const residents = await download(page, 'tenants');
    expect(residents).toHaveLength(1068);
    expect(different(residents.map(([, mobile]) => mobile))).toBe(1068);
    const bills = await download(page, 'bills');
    expect(bills).toHaveLength(1094);
    expect(different(bills.map(([name, , , , from]) => `${name} ${from}`))).toBe(1094);
    expect(bills.reduce((sum, b) => sum + Number(b.at(-1)), 0)).toBe(81_800);
    const payments = await download(page, 'payments');
    expect(payments).toHaveLength(1086);
    // One a month for each resident.
    expect(different(payments.map(([name, , , on]) => `${name} ${on}`))).toBe(1086);
  });

  await test.step('an open complaint with 120 newer ones after it', async () => {
    await page.goto('/owner/complaints');
    const tap = page.getByRole('button', { name: /Tap drips/ });
    await expect(tap).toContainText('Over 2 days');
    await expect(page.getByText('Fixed (last 100)')).toBeVisible();
    await noHorizontalScroll(page);
    // Marked fixed by mistake: it is the last one fixed, so it is still there to reopen.
    await tap.click();
    await page.getByRole('button', { name: 'Mark fixed' }).click();
    await page.getByLabel('What was done?').fill('Washer replaced');
    await page.getByRole('button', { name: 'Mark fixed' }).click();
    await expect(page.getByText('No open complaints.')).toBeVisible();
    await page.getByText('Fixed (last 100)').click();
    await tap.click();
    await page.getByRole('button', { name: 'Reopen' }).click();
    await expect(tap).toContainText('Over 2 days');
  });

  await test.step('1,060 old ID photos, deleted with one press', async () => {
    await page.goto('/owner/privacy');
    await expect(page.getByText('and 60 more')).toBeVisible();
    await page.getByRole('button', { name: 'Delete 1060 ID photos' }).click();
    await expect(page.getByText('Nothing to delete right now.')).toBeVisible({ timeout: 30_000 });
    expect(
      localSql(
        `select status, count(*) from public.id_documents where org_id = '${org}' group by 1`,
      ),
    ).toBe('deleted|1060');
    expect(localSql(`select count(*) from storage.objects where name like 'org/${org}/%'`)).toBe(
      '0',
    );
  });
  await page.context().close();
});
