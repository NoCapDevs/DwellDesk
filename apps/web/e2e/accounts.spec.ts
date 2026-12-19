import { expect, test } from '@playwright/test';
import { authFile, letters, newPhone, noHorizontalScroll, sendAndEnterCode } from './helpers';

// Accounts (roadmap 1.1, 1.2). Spec: docs/specs/2026-12-19-accounts/spec.md
// Every email here is new, so each one gets its own code (one code a minute per address).

test('an unknown email is told there is no account, and can create an owner account', async ({
  browser,
}) => {
  const page = await newPhone(browser);
  const email = `new-${letters(8)}@example.test`;
  await page.goto('/login');
  await page.getByRole('link', { name: /Sign in/ }).click();
  await sendAndEnterCode(page, email, 'Sign in');

  await expect(page.getByRole('heading', { name: 'No account for this login' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  await noHorizontalScroll(page);

  await page.getByRole('link', { name: 'Create an owner account' }).click();
  await expect(page.getByRole('heading', { name: 'Almost there' })).toBeVisible();
  await page.getByLabel('Your name').fill('Asha Rao');
  await page.getByLabel('PG or hostel name').fill(`Lotus ${letters(4)}`);
  await page.getByLabel('Area and city').fill('Wakad, Pune');
  await page.getByRole('button', { name: 'Set up my PG' }).click();

  // The new PG opens in setup, step 1, with what they typed.
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole('heading', { name: 'Tell us about your PG' })).toBeVisible();
  await expect(page.getByLabel('Area and city')).toHaveValue('Wakad, Pune');
  await page.context().close();
});

test('an owner signs up, sets up a 30-bed PG in five steps, and the warden is welcomed once', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const owner = await newPhone(browser);
  const ownerEmail = `owner-${letters(8)}@example.test`;
  const pg = `Oakwood ${letters(4)}`;

  await owner.goto('/login');
  await owner.getByRole('link', { name: /Create an account/ }).click();
  await expect(owner.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
  await owner.getByRole('link', { name: /I own or run a PG/ }).click();
  await sendAndEnterCode(owner, ownerEmail, 'Continue');
  await owner.getByLabel('Your name').fill('Rajesh Sharma');
  await owner.getByLabel('PG or hostel name').fill(pg);
  await owner.getByLabel('Area and city').fill('Hinjewadi, Pune');
  await owner.getByRole('button', { name: 'Set up my PG' }).click();

  // Setup in five steps: a 30-bed PG, a warden on the way (roadmap 1.3).
  const started = Date.now();
  const wardenEmail = `warden-${letters(8)}@example.test`;
  await expect(owner.getByText(`${pg} · step 1 of 5 · Your PG`)).toBeVisible();
  await owner.getByText('Boys’ PG').click();
  await owner.getByLabel('UPI ID for rent').fill('oakwood@okaxis');
  await owner.getByRole('button', { name: 'Continue' }).click();

  await expect(owner.getByRole('heading', { name: 'How you charge rent' })).toBeVisible();
  await owner.getByText('1 month’s rent').click();
  await owner.getByRole('button', { name: 'Continue' }).click();

  await expect(owner.getByRole('heading', { name: 'Floors, rooms and rent' })).toBeVisible();
  for (const floor of ['ground floor', 'floor 1']) {
    await owner.getByRole('button', { name: `More rooms on ${floor}` }).click();
    await owner
      .getByRole('group', { name: `Beds per room on ${floor}` })
      .getByRole('button', { name: '3 beds per room' })
      .click();
  }
  await expect(owner.getByText('30 beds in 10 rooms')).toBeVisible();
  await owner.getByLabel('Rent per bed, 3-share room').fill('8500');
  await noHorizontalScroll(owner);
  await owner.getByRole('button', { name: 'Continue' }).click();

  await expect(owner.getByRole('heading', { name: 'Who runs the PG day to day?' })).toBeVisible();
  await expect(owner.getByRole('button', { name: 'Skip for now' })).toBeVisible();
  await owner.getByLabel("Warden's name").fill('Mahesh Jadhav');
  await owner.getByLabel("Warden's email").fill(wardenEmail);
  await owner.getByRole('button', { name: '+ Add warden' }).click();
  await expect(owner.getByText(wardenEmail)).toBeVisible();
  await owner.getByRole('button', { name: 'Continue' }).click();

  await expect(owner.getByRole('heading', { name: 'Ready to go live' })).toBeVisible();
  await expect(owner.getByText('10 rooms · 30 beds')).toBeVisible();
  await expect(owner.getByText('3-share ₹8,500')).toBeVisible();
  await expect(owner.getByText('Mahesh Jadhav')).toBeVisible();
  await owner.getByRole('button', { name: 'Go live' }).click();
  await expect(owner.getByRole('heading', { name: `${pg} is live` })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(10 * 60_000);
  await noHorizontalScroll(owner);
  await owner.getByRole('link', { name: 'Go to my dashboard' }).click();
  await expect(owner).toHaveURL(/\/owner$/);
  await expect(owner.getByRole('banner')).toContainText('Hinjewadi, Pune');

  await owner.goto('/owner/staff');
  await expect(owner.getByText('Mahesh Jadhav')).toBeVisible();
  await expect(owner.getByText('Not signed in yet')).toBeVisible();

  // The warden signs in for the first time.
  const warden = await newPhone(browser);
  await warden.clock.install();
  await warden.goto('/login/sign-in');
  await sendAndEnterCode(warden, wardenEmail, 'Sign in');
  await expect(warden.getByRole('heading', { name: 'Hi Mahesh' })).toBeVisible();
  await expect(warden.getByText(`Rajesh added you as warden at ${pg}.`)).toBeVisible();
  await expect(
    warden.getByText('Money totals and ID documents stay with the owner.'),
  ).toBeVisible();
  await noHorizontalScroll(warden);
  await warden.getByRole('button', { name: 'Let’s go' }).click();
  await expect(warden).toHaveURL(/\/warden$/);
  await warden.goto('/');
  await expect(warden).toHaveURL(/\/warden$/); // the welcome shows once

  // The owner sees them as signed in, then removes them.
  await owner.reload();
  await expect(owner.getByText('Not signed in yet')).toHaveCount(0);
  await owner.getByRole('button', { name: /Mahesh Jadhav/ }).click();
  await owner.getByRole('button', { name: 'Remove warden' }).click();
  await owner.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(owner.getByText('Warden removed')).toBeVisible();

  // Within a minute the open warden screen moves them out.
  await warden.clock.fastForward(61_000);
  await expect(warden.getByRole('heading', { name: 'No account for this login' })).toBeVisible();

  await owner.context().close();
  await warden.context().close();
});

test.describe('an owner who already has an account', () => {
  test.use({ storageState: authFile('owner') });

  test('is told to sign in instead', async ({ page }) => {
    await page.goto('/welcome?as=owner');
    await expect(page.getByRole('heading', { name: 'You already have an account' })).toBeVisible();
    await expect(page.getByText(/owner@sunrise\.test is Demo Owner’s login/)).toBeVisible();
    await page.getByRole('link', { name: 'Sign in instead' }).click();
    await expect(page).toHaveURL(/\/owner$/);
  });
});
