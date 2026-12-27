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
// one bill in cash and one online, then gives notice and is settled. More: rent-proof.spec.ts.
// Each run makes its own tenant, so runs don't depend on each other.

const first = `Esha${letters(1).toUpperCase()}${letters(4)}`;
const fullName = `${first} Testcase`;
const mobile = `9${digits(9)}`;

/** The rupee figure on a label/value line (both the owner's and the tenant's breakdowns). */
function line(page: Page, label: RegExp) {
  return page.locator('p', { has: page.locator('span', { hasText: label }) }).locator('span.num');
}

/** The owner opens what this resident sent and approves it. */
async function approveNext(owner: Page, amount: RegExp) {
  await owner.goto('/owner');
  await owner
    .getByRole('region', { name: /^Rent to approve/ })
    .getByRole('listitem')
    .filter({ hasText: fullName })
    .getByRole('link')
    .click();
  await owner.getByRole('button', { name: amount }).click();
  await expect(owner.getByRole('heading', { name: 'Approved' })).toBeVisible();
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
    await expect(tenant.getByRole('group', { name: /rent$/ }).first()).toBeVisible();
    await expect(tenant.getByRole('group', { name: 'Security deposit' })).toBeVisible();
  });

  test('warden cash → confirmed by the resident → owner approves', async () => {
    await warden.goto('/warden/cash');
    await warden.getByRole('button', { name: 'Record cash' }).click();
    const sheet = warden.getByRole('dialog');
    const option = sheet.getByRole('option', { name: new RegExp(`${fullName}.*Security deposit`) });
    await sheet.getByRole('combobox').selectOption({ label: (await option.textContent())!.trim() });
    await expect(sheet.getByText('₹5,000').first()).toBeVisible();
    await sheet.getByRole('button', { name: 'Send to owner' }).click();
    await expect(warden.getByText('Sent to the owner')).toBeVisible();

    await tenant.goto(tenantLink);
    const deposit = tenant.getByRole('group', { name: 'Security deposit' });
    await deposit.getByRole('button', { name: 'Yes, send for approval' }).click();
    await expect(deposit.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();
    await approveNext(owner, /^Approve ₹5,000$/);
  });

  test('screenshot → owner approves → receipt', async () => {
    await tenant.goto(tenantLink);
    // Near the end of a month next month's bill is there too: each has its own screenshot.
    const rent = tenant.getByRole('group', { name: /rent$/ });
    const count = await rent.count();
    for (let i = 0; i < count; i++) {
      const bill = rent.first();
      await bill.locator('input[type=file]').setInputFiles(await idPhoto(tenant));
      await bill.getByRole('button', { name: 'Send for approval' }).click();
      await expect(bill.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();
      await approveNext(owner, /^Approve ₹/);
      await tenant.reload();
      await expect(rent).toHaveCount(count - i - 1);
    }
    await expect(tenant.getByText('All paid')).toBeVisible();
    const receipts = tenant
      .getByRole('region', { name: 'Paid bills' })
      .getByRole('link', { name: 'Receipt' });
    await expect(receipts).toHaveCount(count + 1);
    await receipts.first().click();
    await expect(tenant).toHaveURL(/\/receipt\/[0-9a-f-]{36}$/);
    await expect(tenant.getByText(/^R-\d{4}$/)).toBeVisible();
    await expect(tenant.getByText(fullName)).toBeVisible();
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
