import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  digits,
  idPhoto,
  letters,
  newPhone,
  noHorizontalScroll,
  sendAndEnterCode,
} from './helpers';

// Existing residents' week (roadmap 1.6). Spec: docs/specs/2026-12-19-residents-week/spec.md

/** A new owner takes a 16-bed PG live (2 floors × 4 rooms × 2 beds) with one warden. */
async function newLivePg(browser: Browser, wardenEmail: string) {
  const owner = await newPhone(browser);
  const pg = `Lotus ${letters(4)}`;
  await owner.goto('/login/create/owner');
  await sendAndEnterCode(owner, `owner-${letters(8)}@example.test`, 'Continue');
  await owner.getByLabel('Your name').fill('Rajesh Sharma');
  await owner.getByLabel('PG or hostel name').fill(pg);
  await owner.getByLabel('Area and city').fill('Wakad, Pune');
  await owner.getByRole('button', { name: 'Set up my PG' }).click();
  await owner.getByText('Boys’ PG').click();
  await owner.getByLabel('UPI ID for rent').fill('lotus@okaxis');
  await owner.getByRole('button', { name: 'Continue' }).click();
  await owner.getByRole('heading', { name: 'How you charge rent' }).waitFor();
  await owner.getByRole('button', { name: 'Continue' }).click(); // 2 months' deposit
  await owner.getByLabel('Rent per bed, 2-share room').fill('10000');
  await owner.getByRole('button', { name: 'Continue' }).click();
  await owner.getByLabel("Warden's name").fill('Mahesh Jadhav');
  await owner.getByLabel("Warden's email").fill(wardenEmail);
  await owner.getByRole('button', { name: '+ Add warden' }).click();
  await expect(owner.getByText(wardenEmail)).toBeVisible();
  await owner.getByRole('button', { name: 'Continue' }).click();
  await owner.getByRole('button', { name: 'Go live' }).click();
  await expect(owner.getByRole('heading', { name: `${pg} is live` })).toBeVisible();
  const link = (await owner.getByTestId('residents-link').textContent())!.trim();
  expect(link).toMatch(/\/r\/[A-Za-z0-9_-]{43}$/);
  return { owner, pg, link };
}

async function residentSignsIn(page: Page, link: string, email: string) {
  await page.goto(link);
  await page.getByRole('link', { name: 'Start' }).click();
  await expect(page.getByRole('heading', { name: 'First, sign in' })).toBeVisible();
  await sendAndEnterCode(page, email, 'Sign in');
  await expect(page.getByRole('heading', { name: 'Where do you stay?' })).toBeVisible();
}

/** Picks a free bed, fills in the form with an ID photo, and sends it. */
async function sendDetails(page: Page, room: string, bed: string, fullName: string) {
  await page.getByRole('button', { name: `Room ${room}, bed ${bed}` }).click();
  await expect(page.getByText(`✓ Room ${room}-${bed}`)).toBeVisible();
  await noHorizontalScroll(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill(fullName);
  await page.getByLabel('Mobile number').fill(`98${digits(8)}`);
  await page.getByLabel('College or company').fill('Infosys');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Their name').fill('Sunita Joshi');
  await page.getByLabel('Their mobile').fill(`97${digits(8)}`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('input[name=idFile]').setInputFiles(await idPhoto(page));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/house rules/).check();
  await page.getByLabel(/can keep my details/).check();
  await page.getByRole('button', { name: 'Send to my warden' }).click();
  await expect(
    page.getByRole('heading', { name: `Thanks, ${fullName.split(' ')[0]}!` }),
  ).toBeVisible();
}

test('residents fill in their own details, staff check them, the owner locks', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const wardenEmail = `warden-${letters(8)}@example.test`;
  const { owner, pg, link } = await newLivePg(browser, wardenEmail);

  // Resident 1 claims G01-A through the link.
  const neha = await newPhone(browser);
  await residentSignsIn(neha, link, `neha-${letters(6)}@example.test`);
  await sendDetails(neha, 'G01', 'A', 'Neha Joshi');
  await expect(neha.getByText(/check Room G01-A against the register/)).toBeVisible();

  // Resident 2 can't take the same bed.
  const kiran = await newPhone(browser);
  await residentSignsIn(kiran, link, `kiran-${letters(6)}@example.test`);
  await expect(kiran.getByRole('button', { name: 'Room G01, bed A, taken' })).toBeDisabled();

  // The warden checks: rent and deposit come prefilled from the standard rent and rule.
  const warden = await newPhone(browser);
  await warden.goto('/login/sign-in');
  await sendAndEnterCode(warden, wardenEmail, 'Sign in');
  await warden.getByRole('button', { name: 'Let’s go' }).click();
  await warden.getByRole('link', { name: 'Check 1 waiting' }).click();
  await expect(warden.getByRole('heading', { name: 'Existing residents' })).toBeVisible();
  await expect(warden.getByText('ID photo sent · only the owner can open it')).toBeVisible();
  await expect(warden.getByLabel('Rent (₹)')).toHaveValue('10000');
  await expect(warden.getByLabel('Deposit held (₹)')).toHaveValue('20000');
  await warden.getByRole('button', { name: 'Confirm' }).click();
  await expect(warden.getByRole('heading', { name: 'Confirmed · 1' })).toBeVisible();

  // A grey bed: someone who won't fill the form. Another bed is really empty.
  await warden.getByRole('button', { name: 'Add someone to Room G01-B' }).click();
  await warden.getByLabel('Their name').fill('Arjun Rao');
  await warden.getByLabel('Mobile number').fill(`96${digits(8)}`);
  await warden.getByRole('button', { name: 'Add to Room G01-B' }).click();
  await expect(warden.getByRole('heading', { name: 'Confirmed · 2' })).toBeVisible();
  await warden.getByRole('button', { name: 'Room G02-A is empty' }).click();
  await expect(warden.getByRole('button', { name: 'Room G02-A is not empty' })).toBeVisible();
  await expect(warden.getByRole('button', { name: 'Lock resident list' })).toHaveCount(0);
  await noHorizontalScroll(warden);

  // Kiran asks for another bed but doesn't live here, so the owner deletes their ID photo.
  await sendDetails(kiran, 'G02', 'B', 'Kiran Rao');
  await warden.reload();
  await warden.getByRole('button', { name: 'Not living here' }).click();
  await expect(warden.getByText('Marked not living here')).toBeVisible();
  await owner.goto('/owner/privacy');
  await expect(owner.getByRole('listitem').filter({ hasText: 'Kiran Rao' })).toBeVisible();
  await owner.getByRole('button', { name: 'Delete 1 ID photo' }).click();
  await expect(owner.getByText('Nothing to delete right now.')).toBeVisible();

  // The owner locks; residents become tenancies.
  await owner.goto('/owner');
  await owner.getByRole('link', { name: 'Open the list' }).click();
  await owner.getByRole('button', { name: 'Lock resident list' }).click();
  await expect(owner.getByText('Locked: 2 residents on DwellDesk')).toBeVisible();
  await owner.goto('/owner/beds');
  await expect(owner.getByText('Neha Joshi')).toBeVisible();
  await expect(owner.getByText('Arjun Rao')).toBeVisible();

  // The link is closed now; Neha sees she is confirmed.
  await neha.goto(link);
  await expect(neha.getByRole('heading', { name: 'You’re confirmed, Neha' })).toBeVisible();
  await kiran.reload();
  await expect(kiran.getByRole('heading', { name: 'This link has closed' })).toBeVisible();
  expect(pg).toBeTruthy();

  for (const p of [owner, neha, kiran, warden]) await p.context().close();
});
