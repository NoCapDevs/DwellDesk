import { expect, test, type Page } from '@playwright/test';
import {
  digits,
  idPhoto,
  letters,
  newPhone,
  noHorizontalScroll,
  sendAndEnterCode,
  todayInKolkata,
} from './helpers';

// The four critical flows (techstack.md), told as one tenant's stay: joins by link, pays
// cash to the warden and the rest by UPI, then gives notice and is settled.
// Each run makes its own tenant, so runs don't depend on each other.

const first = `Esha${letters(1).toUpperCase()}${letters(4)}`;
const fullName = `${first} Testcase`;
const mobile = `9${digits(9)}`;

/** The rupee figure on a label/value line (both the owner's and the tenant's breakdowns). */
function line(page: Page, label: RegExp) {
  return page.locator('p', { has: page.locator('span', { hasText: label }) }).locator('span.num');
}

/** A payment card under "Waiting for your OK" on the owner's Rent tab. */
function waitingCard(owner: Page, by: string) {
  return owner
    .getByRole('region', { name: 'Waiting for your OK' })
    .locator(':scope > *', { hasText: fullName })
    .filter({ hasText: by });
}

test.describe.serial('one tenant, joining to leaving', () => {
  let owner: Page;
  let warden: Page;
  let tenant: Page;
  let tenancyId = '';
  let tenantLink = '';

  test.beforeAll(async ({ browser }) => {
    owner = await newPhone(browser, 'owner');
    warden = await newPhone(browser, 'warden');
    tenant = await newPhone(browser);
  });

  test.afterAll(async () => {
    for (const p of [owner, warden, tenant]) await p?.context().close();
  });

  test('joining link → the resident joins', async () => {
    // Owner: joining link for the first empty bed, at their own rent.
    await owner.goto('/owner/beds');
    const bed = owner.getByRole('button', { name: /, Empty$/ }).first();
    const [, room, label] = /^Room (\S+) bed (\S+),/.exec((await bed.getAttribute('aria-label'))!)!;
    await bed.click();
    await expect(owner.getByLabel('Rent / month (₹)')).toHaveValue('9000');
    await owner.getByLabel('Rent / month (₹)').fill('8500');
    await owner.getByLabel('Deposit (₹)').fill('5000');
    await owner.getByRole('button', { name: 'Create joining link' }).click();
    await expect(owner.getByText('Link ready')).toBeVisible();
    await expect(owner.getByTestId('join-link')).toHaveText(/^https?:\/\/.+\/j\/[\w-]{43}$/);
    const link = (await owner.getByTestId('join-link').textContent())!.trim();

    // Tenant: the terms first, then an account, then four short steps.
    await tenant.goto(new URL(link).pathname);
    await expect(tenant.getByText(`Room ${room} · Bed ${label}`, { exact: false })).toBeVisible();
    await expect(tenant.getByText(/₹8,500/).first()).toBeVisible();
    await tenant.getByRole('link', { name: 'Looks good, let’s go' }).click();
    await sendAndEnterCode(tenant, `esha-${letters(6)}@example.test`, 'Sign in');
    await tenant.getByLabel('Full name').fill(fullName);
    await tenant.getByLabel('Mobile number').fill(mobile);
    await tenant.getByRole('button', { name: 'Continue' }).click();
    await tenant.getByLabel('Their name').fill('Sunita Testcase');
    await tenant.getByLabel('Their mobile').fill(`97${digits(8)}`);
    await tenant.getByRole('button', { name: 'Continue' }).click();
    await tenant.locator('input[name=idFile]').setInputFiles(await idPhoto(tenant));
    await tenant.getByRole('button', { name: 'Continue' }).click();
    await tenant.getByLabel(/house rules/).check();
    await tenant.getByLabel(/can keep my details/).check();
    await noHorizontalScroll(tenant);
    await tenant.getByRole('button', { name: 'Join' }).click();
    await expect(tenant.getByRole('heading', { name: `You’re in, ${first}!` })).toBeVisible();

    // They have moved in, and wait for the owner like everyone who joins through a link.
    await owner.goto('/owner');
    await owner.getByText(`Approve ${fullName}`).click();
    const joiner = owner.getByRole('group', { name: fullName });
    await joiner.getByRole('link', { name: /See their details/ }).click();
    await expect(owner.getByText('Waiting for your approval')).toBeVisible();
    await owner.getByRole('link', { name: /Approve on New residents/ }).click();
    await joiner.getByRole('button', { name: 'Approve' }).click();
    await expect(owner.getByText(`Approved: ${fullName}`)).toBeVisible();
    await expect(joiner).toHaveCount(0);

    await owner.goto('/owner/beds');
    await owner
      .getByRole('button', { name: new RegExp(`^Room ${room} bed ${label}, Occupied`) })
      .click();
    const moveOut = await owner
      .getByRole('link', { name: 'Move-out and deposit →' })
      .getAttribute('href');
    tenancyId = moveOut!.split('/').pop()!;

    // Bills are made by the owner pressing Create bills (until the worker exists).
    await owner.goto('/owner/rent');
    // Dry run first: each bill is listed before anything is saved.
    await owner.getByText('See each bill before creating').click();
    await expect(owner.getByTestId('bills-preview').getByText(fullName).first()).toBeVisible();
    await owner.getByRole('button', { name: 'Create bills' }).click();
    await expect(owner.getByText('Bills ready')).toHaveCount(0);

    await owner.goto(`/owner/approvals/${tenancyId}`);
    await owner.getByRole('button', { name: 'View ID' }).click();
    const id = owner.getByRole('img', { name: 'ID document' });
    await expect(id).toBeVisible();
    await expect
      .poll(() => id.evaluate((i) => (i as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await owner.getByRole('button', { name: 'Send their page on WhatsApp' }).click();
    const wa = await owner.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href');
    tenantLink = /\/t\/[\w-]+/.exec(decodeURIComponent(wa!))![0];
    await noHorizontalScroll(owner);

    // Tenant: their page has the first rent and the deposit bill.
    await tenant.goto(tenantLink);
    await expect(tenant.getByRole('heading', { name: `Hi ${first}` })).toBeVisible();
    await expect(tenant.getByText('Rent due')).toBeVisible();
    await expect(tenant.getByText('Security deposit').first()).toBeVisible();
  });

  test('warden cash → owner approve', async () => {
    await warden.goto('/warden/cash');
    await warden.getByRole('combobox', { name: /^Resident/ }).selectOption(tenancyId);
    await warden.getByLabel('Amount received').fill('2000');
    await warden.getByRole('button', { name: 'Send to owner' }).click();
    await expect(warden.getByText('Sent to the owner for OK')).toBeVisible();

    await owner.goto('/owner/rent');
    const card = waitingCard(owner, 'Entered by your warden');
    await expect(card).toContainText('₹2,000');
    await card.getByRole('button', { name: 'Confirm' }).click();
    await expect(card).toHaveCount(0);
  });

  test('invoice → UPI reference → confirm', async () => {
    await tenant.goto(tenantLink);
    await tenant.getByText(/send the UPI reference/).click();
    // The amount starts at what they owe; they pay all of it.
    await expect(tenant.getByLabel('Amount you paid')).not.toHaveValue('');
    const ref = digits(12);
    await tenant.getByLabel('UPI reference number').fill(ref);
    await tenant.getByRole('button', { name: 'Send to my PG' }).click();
    await expect(tenant.getByText(/A payment is waiting for your PG/)).toBeVisible();

    await owner.goto('/owner/rent');
    const card = waitingCard(owner, 'Sent by the resident');
    await expect(card).toContainText(ref);
    await card.getByRole('button', { name: 'Confirm' }).click();
    await expect(card).toHaveCount(0);

    await tenant.reload();
    await expect(tenant.getByText('All paid')).toBeVisible();

    // Both payments have receipts; the newest is the UPI one.
    const receipts = tenant.getByRole('region', { name: 'Receipts' }).getByRole('link');
    await expect(receipts).toHaveCount(2);
    await receipts.first().click();
    await expect(tenant).toHaveURL(/\/receipt\/[0-9a-f-]{36}$/);
    await expect(tenant.getByText(/^R-\d{4}$/)).toBeVisible();
    await expect(tenant.getByText(fullName)).toBeVisible();
    await expect(tenant.getByText(ref)).toBeVisible();
    await expect(tenant.getByText(/^Rupees .+ only$/)).toBeVisible();
    await expect(tenant.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
    await noHorizontalScroll(tenant);
  });

  test('notice → settlement', async () => {
    // Tenant gives notice from their page, leaving today.
    await tenant.goto(tenantLink);
    await tenant.getByText('Give notice', { exact: true }).click();
    await tenant.getByLabel('Your last day').fill(todayInKolkata());
    await tenant.getByRole('button', { name: 'Send notice' }).click();
    await expect(tenant.getByText(/Your PG will confirm/).first()).toBeVisible();

    // Owner confirms the date, waives the short-notice charge and refunds the deposit.
    await owner.goto(`/owner/beds/move-out/${tenancyId}`);
    await expect(owner.getByText(`${fullName} wants to leave on`, { exact: false })).toBeVisible();
    await owner.getByRole('button', { name: 'Confirm leaving date' }).click();
    await expect(owner.getByText('Deductions')).toBeVisible();
    await owner.getByLabel('Deduction 1 reason').fill('');
    await owner.getByLabel('Deduction 1 amount in rupees').fill('');
    await expect(line(owner, /^Deposit held$/).first()).toHaveText('₹5,000');
    await owner.getByText('UPI', { exact: true }).click();
    await owner.getByRole('button', { name: 'Settle · give back ₹5,000' }).click();
    await expect(line(owner, /^Given back/)).toHaveText('₹5,000');
    await noHorizontalScroll(owner);

    // Tenant sees the same breakdown.
    await tenant.reload();
    await expect(tenant.getByText('Your deposit')).toBeVisible();
    await expect(line(tenant, /^Deposit$/)).toHaveText('₹5,000');
    await expect(line(tenant, /^Given back/)).toHaveText('₹5,000');
    await noHorizontalScroll(tenant);
  });
});
