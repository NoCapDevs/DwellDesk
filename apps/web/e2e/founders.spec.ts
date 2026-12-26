import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { newPhone, noHorizontalScroll, signIn, todayInKolkata } from './helpers';

// The founder page. Spec: docs/specs/2026-12-26-wa-task-12-founder-page/spec.md
const FOUNDER = 'founder@dwelldesk.test';
const KORAMANGALA = '44444444-4444-7444-8444-444444444441';
const HSR = '44444444-4444-7444-8444-444444444442';

const localSql = (sql: string) =>
  execFileSync('docker', ['exec', 'supabase_db_dwelldesk', 'psql', '-U', 'postgres', '-qAtc', sql])
    .toString()
    .trim();

/** Messages we couldn't answer, as if the app had crashed on them. */
const failed = (pg: string, n: number, ago: string, error: string) =>
  localSql(`insert into public.wa_messages
    (org_id, property_id, wa_id, wa_message_id, direction, kind, outcome, work_status, attempts, error, created_at)
    select org_id, id, '919600000099', 'wamid.founder' || gen_random_uuid(), 'in', 'text',
      '{"result": "known", "role": "owner"}', 'failed', 4, '${error}', now() - interval '${ago}'
    from public.properties, generate_series(1, ${n}) where id = '${pg}'`);

const clean = () =>
  localSql(`delete from public.wa_messages where reply_to in (select id from public.wa_messages where wa_id = '919600000099');
    delete from public.wa_messages where wa_id = '919600000099';
    update public.wa_settings set messages_on = true, assistant_on = true;`);

test.beforeEach(clean);
test.afterEach(clean);

test('only founders can open the founder page', async ({ browser }) => {
  for (const role of ['owner', 'warden', undefined] as const) {
    const page = await newPhone(browser, role);
    const res = await page.goto('/founders');
    expect(res?.status()).toBe(404);
    await expect(page.getByText('Failed today')).toHaveCount(0);
    await page.context().close();
  }
});

test('a founder finds a failed message, tries again, and uses the switches', async ({ page }) => {
  localSql('delete from public.wa_figure_checks');
  failed(HSR, 49, '50 hours', 'gave_up');
  failed(KORAMANGALA, 1, '0 minutes', 'crash');
  await signIn(page, FOUNDER);
  await expect(page).toHaveURL(/\/welcome/);
  await page.goto('/founders');
  await expect(page.getByText('Failed today')).toBeVisible();
  await noHorizontalScroll(page);

  // The morning check: not yet, no difference, one PG that differs (its amounts stay in the database).
  const same = page.getByRole('region', { name: 'WhatsApp and website figures' });
  await expect(same.getByText('Not checked yet')).toBeVisible();
  expect(localSql('select public.wa_check_figures()')).toMatch(/^\d+ PGs checked, 0 different$/);
  await page.reload();
  await expect(same.getByText(/^No difference since/)).toBeVisible();
  localSql(`insert into public.wa_figure_checks (checked_at, checked, live, different)
    values (now() - interval '27 hours', 1, 2, '[{"property_id": "${HSR}", "figures": [{"figure": "late", "web": 7654, "whatsapp": 7655},
      {"figure": "each:x", "web": [7654, null], "whatsapp": null}]}]'); delete from public.wa_figure_checks where different = '[]'`);
  await page.reload();
  await expect(same.getByRole('listitem')).toHaveText(
    'Sunrise HSR, Bengaluru: What a resident owes, Late residents',
  );
  await expect(same.getByText('This morning’s check didn’t run.')).toBeVisible();
  await expect(same.getByText(/^1 of 2 PGs checked/)).toBeVisible();
  await expect(page.getByText(/765[45]/)).toHaveCount(0);
  await noHorizontalScroll(page);
  localSql('delete from public.wa_figure_checks');

  // Found by PG and day.
  await page.getByLabel('PG name').fill('koramangala');
  await page.getByLabel('Day', { exact: true }).fill(todayInKolkata());
  await page.getByLabel('Message', { exact: true }).selectOption('answer');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByRole('heading', { name: '1 failed' })).toBeVisible();
  await expect(page.getByText('A fault in DwellDesk')).toBeVisible();
  await expect(page.getByLabel('PG name')).toHaveValue('koramangala');
  await page.getByRole('button', { name: /^Try again/ }).click();
  await expect(page.getByText(/^Trying again/)).toBeVisible();
  await expect(page.getByRole('heading', { name: '0 failed' })).toBeVisible();

  // More than one page.
  await page.getByRole('link', { name: 'Clear filters' }).click();
  await page.getByRole('link', { name: 'Older' }).click();
  await expect(page.getByText(/^Page 2 of/)).toBeVisible();

  // Reading what wasn't understood is recorded, once.
  const reads = () =>
    Number(
      localSql("select count(*) from public.founder_log where action = 'read_not_understood'"),
    );
  const before = reads();
  await page.getByRole('link', { name: 'Not understood' }).click();
  await expect(page.getByRole('heading', { name: 'Not understood' })).toBeVisible();
  expect(reads()).toBe(before + 1);
  await noHorizontalScroll(page);

  // One PG's switch, with a confirm step.
  await page.getByRole('link', { name: 'PGs', exact: true }).click();
  const hsr = page.getByRole('group', { name: 'Sunrise HSR, Bengaluru' });
  const answers = hsr.getByRole('switch', { name: 'Answers' });
  const was = await answers.getAttribute('aria-checked');
  await answers.click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(answers).toHaveAttribute('aria-checked', was!);
  for (const next of was === 'true' ? ['false', 'true'] : ['true', 'false']) {
    await answers.click();
    await page.getByRole('button', { name: next === 'true' ? 'Turn on' : 'Turn off' }).click();
    await expect(answers).toHaveAttribute('aria-checked', next);
  }
  await noHorizontalScroll(page);

  // All PGs at once.
  await page.getByRole('link', { name: 'Switches' }).click();
  await page.getByRole('switch', { name: 'All automatic messages' }).click();
  await page.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByText('Automatic messages are off for every PG.')).toBeVisible();
  expect(localSql('select messages_on from public.wa_settings')).toBe('f');
});
