import { expect, test, type Page } from '@playwright/test';

// Needs local Supabase with supabase/seed.sql. Test numbers + code come from
// supabase/config.jsonc (test_otp); they never send an SMS.
const OWNER = '9999900001';
const WARDEN = '9999900002';
const TEST_CODE = '123456';

async function signIn(page: Page, phone: string) {
  await page.goto('/login');
  await page.getByLabel('Your mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(/Enter the 6-digit code/).fill(TEST_CODE);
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
