import { expect, test } from '@playwright/test';
import {
  digits,
  idPhoto,
  letters,
  newPhone,
  noHorizontalScroll,
  sendAndEnterCode,
} from './helpers';

// Desk QR enquiries (roadmap 1.9). Spec: docs/specs/2026-12-20-desk-qr-enquiries/spec.md

test('desk QR enquiry → visit → visited → joining link → moved in', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await newPhone(browser, 'owner');
  const warden = await newPhone(browser, 'warden');
  const name = `Neha${letters(1).toUpperCase()}${letters(4)} Kulkarni`;
  const first = name.split(' ')[0]!;
  const mobile = `98${digits(8)}`;

  // The warden finds the desk QR from Rooms.
  await warden.goto('/warden/beds');
  await warden.getByRole('link', { name: 'Enquiries and desk QR →' }).click();
  await expect(warden.getByRole('heading', { name: 'Enquiries' })).toBeVisible();
  await expect(warden.getByTestId('desk-qr').locator('svg')).toBeVisible();
  await expect(warden.getByTestId('enquiry-link')).toHaveText(/^https?:\/\/.+\/e\/[\w-]{22}$/);
  const link = (await warden.getByTestId('enquiry-link').textContent())!.trim();
  await noHorizontalScroll(warden);

  // A visitor scans it: free beds, then I'm interested in under a minute.
  const visitor = await newPhone(browser);
  const started = Date.now();
  await visitor.goto(new URL(link).pathname);
  await expect(visitor.getByRole('heading', { name: 'Sunrise Koramangala' })).toBeVisible();
  await expect(visitor.getByText('2-share')).toBeVisible();
  await expect(visitor.getByText('₹9,000')).toBeVisible();
  await noHorizontalScroll(visitor);
  await visitor.getByRole('button', { name: 'I’m interested' }).click();
  await visitor.getByRole('button', { name: 'Send' }).click();
  await expect(visitor.getByText('Enter your name')).toBeVisible();
  await visitor.getByLabel('Your name').fill(name);
  await visitor.getByLabel('Mobile number').fill(mobile);
  await visitor.locator('label', { hasText: '2-share' }).click();
  await visitor.locator('fieldset', { hasText: 'Moving in' }).locator('label').nth(1).click();
  await visitor.locator('label', { hasText: 'Evening' }).click();
  await visitor
    .getByText(/Send me WhatsApp messages when a bed opens at Sunrise Koramangala/)
    .click();
  await noHorizontalScroll(visitor);
  await visitor.getByRole('button', { name: 'Send' }).click();
  await expect(visitor.getByText(`Thanks, ${first}!`)).toBeVisible();
  expect(Date.now() - started).toBeLessThan(60_000);

  // The owner sees it on home, fixes a visit, marks visited.
  await owner.goto('/owner');
  await owner.getByText(/new enquir/).click();
  const enquiry = owner.getByLabel(`Enquiry from ${name}`);
  await expect(enquiry.getByText('Bed alerts ✓')).toBeVisible();
  await expect(enquiry.getByText(/2-share · .* · Evening/)).toBeVisible();
  await enquiry.getByRole('button', { name: 'Fix a visit' }).click();
  await enquiry.getByRole('button', { name: 'Save visit' }).click();
  await expect(owner.getByText('Visit fixed').first()).toBeVisible();
  await enquiry.getByRole('button', { name: 'Visited' }).click();
  await expect(enquiry.getByRole('link', { name: 'Send a joining link' })).toBeVisible();

  // Send a joining link: Rooms with the name and mobile filled in.
  await enquiry.getByRole('link', { name: 'Send a joining link' }).click();
  await expect(owner.getByText(`Pick an empty bed for ${name}`)).toBeVisible();
  await owner
    .getByRole('button', { name: /, Empty$/ })
    .first()
    .click();
  await expect(owner.getByLabel('Tenant’s name')).toHaveValue(name);
  await expect(owner.getByLabel('Their mobile')).toHaveValue(mobile);
  await owner.getByRole('button', { name: 'Create joining link' }).click();
  await expect(owner.getByTestId('join-link')).toHaveText(/^https?:\/\/.+\/j\/[\w-]{43}$/);
  const joinLink = (await owner.getByTestId('join-link').textContent())!.trim();
  await owner.goto('/owner/enquiries');
  await expect(owner.getByLabel(`Enquiry from ${name}`).getByText('Link sent')).toBeVisible();

  // They join; the enquiry shows Moved in.
  await visitor.goto(new URL(joinLink).pathname);
  await visitor.getByRole('link', { name: 'Looks good, let’s go' }).click();
  await sendAndEnterCode(visitor, `neha-${letters(6)}@example.test`, 'Sign in');
  await expect(visitor.getByLabel('Mobile number')).toHaveValue(mobile);
  await visitor.getByRole('button', { name: 'Continue' }).click();
  await visitor.getByLabel('Their name').fill('Asha Kulkarni');
  await visitor.getByText('Mother', { exact: true }).click();
  await visitor.getByLabel('Their mobile').fill(`97${digits(8)}`);
  await visitor.getByRole('button', { name: 'Continue' }).click();
  await visitor.locator('input[name=idFile]').setInputFiles(await idPhoto(visitor));
  await visitor.getByRole('button', { name: 'Continue' }).click();
  await visitor.getByLabel(/house rules/).check();
  await visitor.getByLabel(/can keep my details/).check();
  await visitor.getByRole('button', { name: 'Join' }).click();
  await expect(visitor.getByRole('heading', { name: `You’re in, ${first}!` })).toBeVisible();
  await owner.reload();
  await expect(owner.getByLabel(`Enquiry from ${name}`).getByText('Moved in')).toBeVisible();

  for (const p of [owner, warden, visitor]) await p.context().close();
});
