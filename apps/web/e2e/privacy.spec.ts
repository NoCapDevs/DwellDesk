import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { digits, idPhoto, letters, newPhone, sendAndEnterCode } from './helpers';

// 1.19 part 1: a cancelled booking's ID photo is deleted; the owner downloads their data;
// wardens can't reach either.
const fullName = `Nisha${letters(1).toUpperCase()}${letters(4)} Testcase`;

test('a cancelled booking’s ID is deleted, and the owner downloads their tenants', async ({
  browser,
}) => {
  const owner = await newPhone(browser, 'owner');
  const tenant = await newPhone(browser);

  // A booking for next week, with an ID photo…
  await owner.goto('/owner/beds');
  const bed = owner.getByRole('button', { name: /, Empty$/ }).first();
  const [, room, label] = /^Room (\S+) bed (\S+),/.exec((await bed.getAttribute('aria-label'))!)!;
  await bed.click();
  const inAWeek = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  await owner.getByLabel('Moving in').fill(inAWeek);
  await owner.getByRole('button', { name: 'Create joining link' }).click();
  await expect(owner.getByTestId('join-link')).toHaveText(/^https?:\/\/.+\/j\/[\w-]{43}$/);
  const link = (await owner.getByTestId('join-link').textContent())!.trim();
  await tenant.goto(new URL(link).pathname);
  await tenant.getByRole('link', { name: 'Looks good, let’s go' }).click();
  await sendAndEnterCode(tenant, `nisha-${letters(6)}@example.test`, 'Sign in');
  await tenant.getByLabel('Full name').fill(fullName);
  await tenant.getByLabel('Mobile number').fill(`9${digits(9)}`);
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.getByLabel('Their name').fill('Ravi Testcase');
  await tenant.getByLabel('Their mobile').fill(`97${digits(8)}`);
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.locator('input[name=idFile]').setInputFiles(await idPhoto(tenant));
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.getByLabel(/house rules/).check();
  await tenant.getByLabel(/can keep my details/).check();
  await tenant.getByRole('button', { name: 'Join' }).click();
  await expect(tenant.getByRole('heading', { name: /^You’re in/ })).toBeVisible();

  // Rent names the room they booked, and the day they join.
  const month = new Date(inAWeek).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  await owner.goto('/owner/rent');
  await expect(owner.getByRole('listitem').filter({ hasText: fullName })).toContainText(
    `Room ${room} · ${label}, joining ${Number(inAWeek.slice(8))} ${month}`,
  );

  // …that is cancelled before they move in.
  await owner.goto('/owner/beds');
  await owner
    .getByRole('button', { name: new RegExp(`^Room ${room} bed ${label}, Joining`) })
    .click();
  await owner.getByRole('link', { name: 'See their details →' }).click();
  await owner.getByRole('button', { name: 'Cancel this booking' }).click();
  await expect(owner.getByText('This booking was cancelled.')).toBeVisible();

  // The photo is now due; deleting it empties the list.
  await owner.goto('/owner');
  await owner.getByText(/ID photos?( and .*)? to delete/).click();
  await expect(owner).toHaveURL(/\/owner\/privacy$/);
  const row = owner.getByRole('listitem').filter({ hasText: fullName });
  await expect(row).toContainText('Booking cancelled');
  await owner.getByRole('button', { name: /^Delete \d+ ID photos?/ }).click();
  await expect(owner.getByText('Nothing to delete right now.')).toBeVisible();

  // Download: a CSV with the tenant, and nothing about their ID.
  const [download] = await Promise.all([
    owner.waitForEvent('download'),
    owner.getByRole('link', { name: /Residents/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^sunrise-koramangala-tenants-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const csv = fs.readFileSync((await download.path())!, 'utf8');
  expect(csv.split('\r\n')[0]).toBe(
    '﻿Name,Mobile,Email,Room,Bed,Status,Joined,Leaving,Monthly rent',
  );
  expect(csv).toContain(`${fullName},`);
  expect(csv).toMatch(new RegExp(`${fullName},\\d{10},.*,Cancelled,`));
  expect(csv.toLowerCase()).not.toContain('aadhaar');

  await owner.context().close();
  await tenant.context().close();
});

test('a warden can’t reach privacy or downloads', async ({ browser }) => {
  const warden = await newPhone(browser, 'warden');
  for (const url of ['/owner/privacy', '/owner/export/tenants']) {
    await warden.goto(url);
    await expect(warden).toHaveURL(/\/warden$/);
  }
  await warden.context().close();
});
