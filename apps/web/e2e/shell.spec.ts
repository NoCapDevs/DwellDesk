import { expect, test, type Page } from '@playwright/test';

// Needs local Supabase with supabase/seed.sql. Sign-in codes are emailed; local Supabase
// delivers every email to Mailpit, which we read through its API.
const OWNER = 'owner@sunrise.test';
const WARDEN = 'warden@sunrise.test';
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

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

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Your email').fill(email);
  const since = Date.now() - 1000;
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(`code sent to ${email}`)).toBeVisible();
  await page.getByLabel(/Enter the 6-digit code/).fill(await latestCode(email, since));
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
}

test('signed-out visits to staff areas go to sign in', async ({ page }) => {
  await page.goto('/owner');
  await expect(page).toHaveURL(/\/login$/);
  // Email only for now: no phone field or switch.
  await expect(page.getByLabel('Your mobile number')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /mobile number/ })).toHaveCount(0);
});

test('owner signs in and sees their PG at 390px', async ({ page }) => {
  await signIn(page, OWNER);
  await expect(page).toHaveURL(/\/owner$/);
  await expect(page.getByRole('banner')).toContainText('Sunrise PG');
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const label of ['Home', 'Beds', 'Staff', 'Building']) await expect(nav).toContainText(label);
  await noHorizontalScroll(page);
});

test('warden sees only their building and no owner screens', async ({ page }) => {
  await signIn(page, WARDEN);
  await expect(page).toHaveURL(/\/warden$/);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).not.toContainText('Staff');
  await expect(nav).not.toContainText('Building');
  await expect(page.getByRole('banner')).toContainText('Sunrise Koramangala');
  // Owner URLs bounce back to the warden area ("hide, don't lock").
  await page.goto('/owner/setup');
  await expect(page).toHaveURL(/\/warden$/);
  await noHorizontalScroll(page);
});

test('tenant page renders without staff chrome', async ({ page }) => {
  await page.goto('/t/demo-token');
  await expect(page.getByText('Rent due')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
});
