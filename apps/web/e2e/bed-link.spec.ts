import { expect, test } from '@playwright/test';
import {
  digits,
  idPhoto,
  letters,
  newPhone,
  noHorizontalScroll,
  sendAndEnterCode,
} from './helpers';

// Bed joining link (roadmap 1.7). Spec: docs/specs/2026-12-20-bed-joining-link/spec.md

test('warden discount → owner flags, then approves', async ({ browser }) => {
  test.setTimeout(90_000);
  const warden = await newPhone(browser, 'warden');
  const owner = await newPhone(browser, 'owner');
  const tenant = await newPhone(browser);
  const name = `Aditi${letters(1).toUpperCase()}${letters(4)} Deshmukh`;
  const first = name.split(' ')[0]!;

  // The warden makes a link: terms prefilled from the standard; they give a discount.
  await warden.goto('/warden/beds');
  const bed = warden.getByRole('button', { name: /, Empty$/ }).first();
  const [, room, label] = /^Room (\S+) bed (\S+),/.exec((await bed.getAttribute('aria-label'))!)!;
  await bed.click();
  await expect(warden.getByLabel('Rent / month (₹)')).toHaveValue('9000');
  await expect(warden.getByLabel('Deposit (₹)')).toHaveValue('18000');
  await expect(warden.getByText(/Standard rent for this room is ₹9,000/)).toBeVisible();
  await warden.getByLabel('Rent / month (₹)').fill('8500');
  await warden.getByText('AC', { exact: true }).click();
  await warden.getByText('Study table', { exact: true }).click();
  await warden.getByLabel('Tenant’s name').fill(name);
  await noHorizontalScroll(warden);
  await warden.getByRole('button', { name: 'Create joining link' }).click();
  await expect(warden.getByText('Link ready')).toBeVisible();
  await expect(warden.getByText(/Rent differs from your standard ₹9,000/)).toBeVisible();
  await expect(warden.getByTestId('join-message')).toContainText(`Hi ${first}!`);
  await expect(warden.getByTestId('join-link')).toHaveText(/^https?:\/\/.+\/j\/[\w-]{43}$/);
  const link = (await warden.getByTestId('join-link').textContent())!.trim();
  await warden.reload();
  await expect(
    warden.getByRole('button', {
      name: new RegExp(`^Room ${room} bed ${label}, Link sent · held`),
    }),
  ).toBeVisible();

  // The tenant sees the fixed terms first, then joins.
  await tenant.goto(new URL(link).pathname);
  await expect(tenant.getByRole('heading', { name: `${first}, your bed is ready` })).toBeVisible();
  await expect(tenant.getByText(/₹8,500/).first()).toBeVisible();
  await expect(tenant.getByText('✓ AC')).toBeVisible();
  await noHorizontalScroll(tenant);
  await tenant.getByRole('link', { name: 'Looks good, let’s go' }).click();
  await sendAndEnterCode(tenant, `aditi-${letters(6)}@example.test`, 'Sign in');
  await expect(tenant.getByLabel('Full name')).toHaveValue(name);
  await tenant.getByLabel('Mobile number').fill(`98${digits(8)}`);
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.getByLabel('Their name').fill('Sunil Deshmukh');
  await tenant.getByText('Father', { exact: true }).click();
  await tenant.getByLabel('Their mobile').fill(`97${digits(8)}`);
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.locator('input[name=idFile]').setInputFiles(await idPhoto(tenant));
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.getByLabel(/house rules/).check();
  await tenant.getByLabel(/can keep my details/).check();
  await tenant.getByRole('button', { name: 'Join' }).click();
  await expect(tenant.getByRole('heading', { name: `You’re in, ${first}!` })).toBeVisible();

  // The link works once.
  const other = await newPhone(browser);
  await other.goto(new URL(link).pathname);
  await expect(other.getByRole('heading', { name: 'This link was already used' })).toBeVisible();

  // The owner gets Approve / Flag; they flag it.
  await owner.goto('/owner');
  await owner.getByText(`Approve ${name}`).click();
  const card = owner.getByRole('group', { name });
  await expect(owner.getByText(`set a different rent for ${name}`)).toBeVisible();
  await expect(owner.getByText('instead of your standard ₹9,000')).toBeVisible();
  await noHorizontalScroll(owner);
  await card.getByRole('button', { name: 'Flag' }).click();
  await expect(owner.getByText(/^Flagged\./)).toBeVisible();
  await expect(card.getByRole('button', { name: 'Flag' })).toHaveCount(0);

  // Bills stay on the standard rent.
  await owner.goto('/owner/beds');
  await owner
    .getByRole('button', { name: new RegExp(`^Room ${room} bed ${label}, Occupied`) })
    .click();
  await expect(owner.getByText('₹9,000', { exact: false }).first()).toBeVisible();

  // Changing their mind: the agreed rent, and it says who approved.
  await owner.goto('/owner/approvals');
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(owner.getByText(`Approved: ${name} pays ₹8,500`)).toBeVisible();
  await expect(card).toHaveCount(0);

  for (const p of [warden, owner, tenant, other]) await p.context().close();
});
