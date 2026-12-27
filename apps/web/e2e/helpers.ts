import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { devices, expect, type Browser, type Page } from '@playwright/test';

// Needs local Supabase with supabase/seed.sql. Sign-in codes are emailed; local Supabase
// delivers every email to Mailpit, which we read through its API.
export const OWNER = 'owner@sunrise.test';
export const WARDEN = 'warden@sunrise.test';
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

export type Role = 'owner' | 'warden';

/** A 390px-wide budget Android phone, in India. */
export const phone = {
  ...devices['Pixel 7'],
  viewport: { width: 390, height: 844 },
  baseURL: 'http://localhost:3000',
  timezoneId: 'Asia/Kolkata',
  locale: 'en-IN',
};

/** Saved signed-in session per role (git-ignored). */
export const authFile = (role: Role) => path.join(import.meta.dirname, '.auth', `${role}.json`);

type MailpitSearch = { messages: { ID: string; Created: string }[] };

/** Newest code emailed to `email` after `since`. */
async function latestCode(email: string, since: number): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const search = (await (
      await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json()) as MailpitSearch;
    const fresh = search.messages.find((m) => Date.parse(m.Created) >= since);
    if (fresh) {
      const message = (await (await fetch(`${MAILPIT}/api/v1/message/${fresh.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(message.Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No sign-in code emailed to ${email}`);
}

export async function signIn(page: Page, email: string) {
  await page.goto('/login/sign-in');
  await sendAndEnterCode(page, email, 'Sign in');
}

/** Types the email, sends the code, reads it from Mailpit and submits it. */
export async function sendAndEnterCode(page: Page, email: string, submit: 'Sign in' | 'Continue') {
  await page.getByLabel('Email', { exact: true }).fill(email);
  const since = Date.now() - 1000;
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(`code sent to ${email}`)).toBeVisible();
  await page.getByLabel(/Enter the 6-digit code/).fill(await latestCode(email, since));
  await page.getByRole('button', { name: submit }).click();
}

/** A saved session is reused for 45 minutes: local Supabase sends one code a minute. */
export function hasFreshSession(role: Role): boolean {
  try {
    return Date.now() - fs.statSync(authFile(role)).mtimeMs < 45 * 60_000;
  } catch {
    return false;
  }
}

/** A new phone: signed in as `role`, or a tenant with no login. */
export async function newPhone(browser: Browser, role?: Role): Promise<Page> {
  const context = await browser.newContext({
    ...phone,
    ...(role ? { storageState: authFile(role) } : {}),
  });
  return context.newPage();
}

/** Runs SQL on the local test database, for what can't be done on a screen. */
export const localSql = (sql: string): string =>
  execFileSync('docker', ['exec', 'supabase_db_dwelldesk', 'psql', '-U', 'postgres', '-qAtc', sql])
    .toString()
    .trim();

/** The seed owner's PG. */
export const KORAMANGALA = '44444444-4444-7444-8444-444444444441';
/** For `localSql`: the rest of the transaction runs as the seed's owner. */
export const asOwner = `select set_config('request.jwt.claims',
    '{"sub":"11111111-1111-7111-8111-111111111111","role":"authenticated"}', true);`;
/** Calls a function as the seed's owner, and returns what it gives. */
export const ownerCall = (call: string): string =>
  localSql(`begin; ${asOwner} select 'is ' || (${call})::text; commit;`).match(/^is (.*)$/m)![1]!;

/** A resident of their own for a test, in an empty bed, with no bills. Take them away with `removeStay`. */
export function addStay(name: string, phoneNumber: string): string {
  removeStay(phoneNumber);
  return ownerCall(`public.add_tenant((select bed_id from public.bed_status
    where property_id = '${KORAMANGALA}' and status = 'vacant' order by bed_id desc limit 1),
    '${name}', '${phoneNumber}', null, (date_trunc('month', public.today_ist()) - interval '3 months')::date, 950000)`);
}
/** Their stay and all that hangs on it. */
export function removeStay(phoneNumber: string) {
  localSql(`
    set session_replication_role = replica;
    create temp table gone as select t.id, t.tenant_id from public.tenancies t
      join public.tenants n on n.id = t.tenant_id where n.phone = '${phoneNumber}';
    delete from public.receipts where payment_id in
      (select id from public.payments where tenancy_id in (select id from gone));
    delete from public.wa_view_codes where message_id in
      (select id from public.wa_messages where tenancy_id in (select id from gone));
    do $$ declare r record; begin
      for r in select c.table_name from information_schema.columns c
        join information_schema.tables t using (table_schema, table_name)
        where table_schema = 'public' and table_type = 'BASE TABLE' and column_name = 'tenancy_id' loop
        execute format('delete from public.%I where tenancy_id in (select id from gone)', r.table_name);
      end loop; end $$;
    delete from public.tenancies where id in (select id from gone);
    delete from public.tenants where phone = '${phoneNumber}';`);
}

export async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
}

/** Today's date in Kolkata as YYYY-MM-DD, as the app's date fields want it. */
export function todayInKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

/** Random lowercase letters, to make each run's tenant unique. */
export function letters(n: number): string {
  return Array.from({ length: n }, () =>
    String.fromCharCode(97 + Math.floor(Math.random() * 26)),
  ).join('');
}

export function digits(n: number): string {
  return Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
}

/** A JPEG drawn in the page, standing in for a photo of an ID card. */
export async function idPhoto(page: Page) {
  const base64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 800;
    const g = c.getContext('2d')!;
    g.fillStyle = '#e8f0ff';
    g.fillRect(0, 0, 1200, 800);
    g.fillStyle = '#123';
    g.font = 'bold 90px sans-serif';
    g.fillText('TEST ID CARD', 120, 420);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]!;
  });
  return { name: 'id.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') };
}
