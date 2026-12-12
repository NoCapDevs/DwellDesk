import { expect, test } from '@playwright/test';
import { authFile, noHorizontalScroll } from './helpers';

test('signed-out visits to staff areas go to sign in', async ({ page }) => {
  await page.goto('/owner');
  await expect(page).toHaveURL(/\/login$/);
  // Email only for now: no phone field or switch.
  await expect(page.getByLabel('Your mobile number')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /mobile number/ })).toHaveCount(0);
});

test.describe('owner', () => {
  test.use({ storageState: authFile('owner') });

  test('sees their PG at 390px', async ({ page }) => {
    await page.goto('/owner');
    await expect(page.getByRole('banner')).toContainText('Sunrise PG');
    const nav = page.getByRole('navigation', { name: 'Main' });
    for (const label of ['Home', 'Beds', 'Staff', 'Building'])
      await expect(nav).toContainText(label);
    await noHorizontalScroll(page);
  });
});

test.describe('warden', () => {
  test.use({ storageState: authFile('warden') });

  test('sees only their building and no owner screens', async ({ page }) => {
    await page.goto('/warden');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav).not.toContainText('Staff');
    await expect(nav).not.toContainText('Building');
    await expect(page.getByRole('banner')).toContainText('Sunrise Koramangala');
    // Owner URLs bounce back to the warden area ("hide, don't lock").
    for (const url of ['/owner/setup', '/owner/approvals', '/owner/rent']) {
      await page.goto(url);
      await expect(page).toHaveURL(/\/warden$/);
    }
    await noHorizontalScroll(page);
  });
});

test('an unknown tenant link says so, without staff chrome', async ({ page }) => {
  await page.goto('/t/not-a-real-link');
  await expect(page.getByRole('heading', { name: "This link doesn't work" })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
});
