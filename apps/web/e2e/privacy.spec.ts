import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { digits, idPhoto, letters, newPhone } from './helpers';

// 1.19 part 1: a cancelled booking's ID photo is deleted; the owner downloads their data;
// wardens can't reach either.
const fullName = `Nisha${letters(1).toUpperCase()}${letters(4)} Testcase`;

test('a cancelled booking’s ID is deleted, and the owner downloads their tenants', async ({
  browser,
}) => {
  const owner = await newPhone(browser, 'owner');
  const tenant = await newPhone(browser);

  // A booking with an ID photo…
  await owner.goto('/owner/beds');
  await owner
    .getByRole('button', { name: /, Empty$/ })
    .first()
    .click();
  await owner.getByRole('button', { name: 'Make joining link' }).click();
  const link = await owner.getByText(/\/j\/[\w-]{43}$/).innerText();
  await tenant.goto(new URL(link).pathname);
  await tenant.getByLabel('Full name').fill(fullName);
  await tenant.getByLabel('Mobile number').fill(`9${digits(9)}`);
  await tenant.getByRole('button', { name: 'Next' }).click();
  await tenant.getByText('Aadhaar', { exact: true }).click();
  await tenant.locator('input[name=idFile]').setInputFiles(await idPhoto(tenant));
  await tenant.getByRole('button', { name: 'Next' }).click();
  await tenant.getByLabel(/I agree/).check();
  await tenant.getByRole('button', { name: 'Send to my PG' }).click();
  await expect(tenant.getByText(/will confirm your bed soon/)).toBeVisible();

  // …that the owner cancels.
  await owner.goto('/owner/approvals');
  await owner.getByText(fullName).click();
  await owner.getByRole('button', { name: 'Cancel this booking' }).click();
  await expect(owner.getByText('This booking was cancelled.')).toBeVisible();

  // The photo is now due; deleting it empties the list.
  await owner.goto('/owner');
  await owner.getByText(/old ID photos? to delete/).click();
  await expect(owner).toHaveURL(/\/owner\/privacy$/);
  const row = owner.getByRole('listitem').filter({ hasText: fullName });
  await expect(row).toContainText('Booking cancelled');
  await owner.getByRole('button', { name: /^Delete \d+ ID photos?$/ }).click();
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
