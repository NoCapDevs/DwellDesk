import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  addStay,
  idPhoto,
  localSql,
  newPhone,
  noHorizontalScroll,
  ownerCall,
  removeStay,
} from './helpers';

// Rent paid at the desk: proof, cash, flags, changing a bill, and the details PDF.
// Spec: docs/specs/2026-12-27-rent-proof/spec.md

const PHONE = '+917199999971';
const NAME = 'Ravi Prooftest';
let stay = '';
let link = '';
let owner: Page;
let warden: Page;
let tenant: Page;
const bills: Record<string, { id: string; name: string }> = {};

/** Rent of ₹9,500 for the month `ago` months back, due on the 5th; with a late fee of ₹300. */
function addBill(key: string, ago: number, fee: boolean) {
  const from = `(date_trunc('month', public.today_ist()) - interval '${ago} months')::date`;
  const to = `(${from} + interval '1 month - 1 day')::date`;
  const id = ownerCall(`public.create_rent_invoice('${stay}', ${from}, ${to}, ${from} + 4,
    jsonb_build_array(jsonb_build_object('kind', 'rent', 'description', 'Rent', 'from', ${from}, 'to', ${to}, 'amount', 950000)))`);
  if (fee)
    localSql(`insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
      select org_id, id, tenancy_id, 'late_fee', 'Late fee', 30000, created_by from public.invoices where id = '${id}'`);
  const month = localSql(`select to_char(${from}, 'FMMonth')`);
  bills[key] = { id, name: `${month} rent` };
}
const now = (key: string) =>
  localSql(`select state || ' ' || paid / 100 || ' ' || waiting / 100 || ' ' || due / 100
    from public.bill_status where invoice_id = '${bills[key]!.id}'`);
const card = (key: string) => tenant.getByRole('group', { name: bills[key]!.name });
/** The bill's card is followed by what to do next, in the same group. */
async function openTenant() {
  await tenant.goto(link);
  await expect(tenant.getByRole('heading', { name: 'Hi Ravi' })).toBeVisible();
}
async function sendScreenshot(key: string) {
  const g = card(key);
  await g.locator('input[type=file]').setInputFiles(await idPhoto(tenant));
  await g.getByRole('button', { name: 'Send for approval' }).click();
  await expect(tenant.getByText('Sent. The owner will check it.')).toBeVisible();
}
const open = (key: string) => owner.goto(`/owner/rent/${bills[key]!.id}`);

test.describe.serial('rent paid at the desk', () => {
  test.beforeAll(async ({ browser }) => {
    stay = addStay(NAME, PHONE);
    link = `/t/${ownerCall(`public.tenant_link_token('${stay}')`)}`;
    addBill('now', 0, true);
    owner = await newPhone(browser, 'owner');
    warden = await newPhone(browser, 'warden');
    tenant = await newPhone(browser);
  });
  test.afterAll(async () => {
    for (const p of [owner, warden, tenant]) await p?.context().close();
    removeStay(PHONE);
  });

  test('a removed late fee changes the bill at once, with one message', async () => {
    await openTenant();
    await expect(card('now')).toContainText('₹9,800');
    // Nothing to pay with, and no amount to type.
    expect(await tenant.content()).not.toMatch(/upi:\/\/|UPI ID/);
    await expect(tenant.locator('input[inputmode=numeric], input[type=number]')).toHaveCount(0);
    await noHorizontalScroll(tenant);

    await owner.goto(`/owner/residents/${stay}`);
    await owner.getByRole('button', { name: 'Change rent or late fee' }).click();
    const sheet = owner.getByRole('dialog');
    await sheet.getByText('Remove', { exact: true }).click();
    await expect(sheet.getByText('₹9,500').last()).toBeVisible();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(owner.getByText('Bill updated. They get one message')).toBeVisible();
    await openTenant();
    await expect(card('now').getByText('₹9,500').first()).toBeVisible();
    expect(now('now')).toBe('not_paid 0 0 9500');
    expect(
      localSql(`select count(*) from public.bill_events where invoice_id = '${bills.now!.id}'
        and kind::text like '%chang%'`),
    ).toBe('1');
  });

  test('₹4,000 cash and a screenshot reach the owner as one request; two taps approve once', async () => {
    await warden.goto('/warden/cash');
    await warden.getByRole('button', { name: 'Record cash' }).click();
    const sheet = warden.getByRole('dialog');
    await sheet.getByRole('combobox').selectOption(bills.now!.id);
    await sheet.getByText('Part of it').click();
    await sheet.getByLabel('Cash you got').fill('4000');
    await expect(sheet.getByText(/₹5,500 is left/)).toBeVisible();
    await noHorizontalScroll(warden);
    await sheet.getByRole('button', { name: 'Send to owner' }).click();
    await expect(warden.getByText('Sent to the owner').first()).toBeVisible();
    expect(now('now')).toBe('part_cash 0 4000 5500');

    await openTenant();
    await expect(tenant.getByRole('heading', { name: 'Pay the remaining ₹5,500' })).toBeVisible();
    await sendScreenshot('now');
    await expect(tenant.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();

    await owner.goto('/owner');
    const request = owner.getByRole('listitem').filter({ hasText: NAME });
    await expect(request).toHaveCount(1);
    await expect(request).toContainText(
      'Rest paid with cash, please verify. The screenshot should show ₹5,500',
    );
    await noHorizontalScroll(owner);
    await request.getByRole('link').click();
    await owner.getByRole('button', { name: 'Open the screenshot' }).click();
    const shot = owner.getByRole('img', { name: 'Payment screenshot 1' });
    await expect
      .poll(() => shot.evaluate((i) => (i as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await noHorizontalScroll(owner);
    await owner.getByRole('button', { name: 'Approve ₹9,500' }).dblclick();
    await expect(owner.getByRole('heading', { name: 'Approved' })).toBeVisible();
    expect(now('now')).toBe('paid 9500 0 0');
    expect(
      localSql(`select string_agg(method || ' ' || amount / 100, ',' order by method) from public.payments
        where tenancy_id = '${stay}'`)
        .split(',')
        .sort(),
    ).toEqual(['cash 4000', 'upi 5500']);

    // Both times, on their page and on the receipt.
    await openTenant();
    const paid = tenant.getByRole('region', { name: 'Paid bills' });
    await expect(paid.getByText(/^Sent .*(am|pm)/)).toBeVisible();
    await expect(paid.getByText(/^Approved by the owner .*(am|pm)/)).toBeVisible();
    await paid.getByRole('link', { name: 'Receipt' }).click();
    await expect(tenant.getByText(/^R-\d{4}$/)).toBeVisible();
    await expect(tenant.getByText('₹9,500').first()).toBeVisible();
    await noHorizontalScroll(tenant);
  });

  test('a flagged short payment: the warden replies with more cash, the owner approves', async () => {
    addBill('last', 1, false);
    await openTenant();
    await sendScreenshot('last');
    await open('last');
    await owner.getByRole('button', { name: 'Flag', exact: true }).click();
    const sheet = owner.getByRole('dialog');
    await sheet.getByText('Amount is less than the bill').click();
    await sheet.getByLabel(/^Note/).fill('It shows ₹9,000');
    await sheet.getByRole('button', { name: /^Send to/ }).click();
    await expect(owner.getByText(/^You flagged it/)).toBeVisible();

    // The resident sees that it is checked, not the owner's note.
    await openTenant();
    await expect(card('last')).toContainText('The owner is checking');
    await expect(tenant.getByText('It shows ₹9,000')).toHaveCount(0);

    await warden.goto('/warden/cash');
    const flag = warden
      .getByRole('region', { name: /^Flagged by the owner/ })
      .locator(`[id="b-${bills.last!.id}"]`);
    await expect(flag).toContainText('It shows ₹9,000');
    await flag.getByLabel('What did Ravi say?').fill('Gave me the ₹500 in cash');
    await flag.getByLabel('More cash you took (optional)').fill('500');
    await flag.getByText('Closed', { exact: true }).click();
    await noHorizontalScroll(warden);
    await flag.getByRole('button', { name: 'Send to owner' }).click();
    await expect(warden.getByText('You replied, the owner is checking')).toBeVisible();
    await expect(warden.getByRole('button', { name: /Approve/ })).toHaveCount(0);

    await owner.goto('/owner');
    await expect(owner.getByRole('listitem').filter({ hasText: NAME })).toContainText(
      'Gave me the ₹500 in cash',
    );
    await open('last');
    await expect(owner.getByText('The screenshot should show ₹9,000')).toBeVisible();
    await owner.getByRole('button', { name: 'Approve ₹9,500' }).click();
    await expect(owner.getByRole('heading', { name: 'Approved' })).toBeVisible();
    expect(now('last')).toBe('paid 9500 0 0');
  });

  test('cash they say is wrong waits for the warden; then the cash alone is approved', async () => {
    addBill('old', 2, false);
    await warden.goto('/warden/cash');
    await warden.getByRole('button', { name: 'Record cash' }).click();
    const sheet = warden.getByRole('dialog');
    await sheet.getByRole('combobox').selectOption(bills.old!.id);
    await sheet.getByRole('button', { name: 'Send to owner' }).click();
    await expect(sheet).toBeHidden();

    // Said by both, it is counted once.
    expect(now('old')).toBe('waiting 0 9500 0');
    await openTenant();
    await expect(card('old')).toContainText('Did you pay this in cash?');
    await card('old').getByRole('button', { name: 'This cash amount is wrong' }).click();
    await card('old').getByRole('button', { name: 'Yes, it is wrong' }).click();
    await expect(tenant.getByText('The owner will check the cash.')).toBeVisible();

    await open('old');
    await expect(owner.getByRole('button', { name: 'Approve ₹9,500' })).toBeDisabled();
    await owner.getByRole('button', { name: 'Flag', exact: true }).click();
    await owner
      .getByRole('dialog')
      .getByRole('button', { name: /^Send to/ })
      .click();
    await expect(owner.getByText(/^You flagged it/)).toBeVisible();

    await warden.goto('/warden/cash');
    const flag = warden.locator(`[id="b-${bills.old!.id}"]`);
    await flag.getByLabel('What did Ravi say?').fill('It was 4,000');
    await flag.getByLabel('Right cash amount (optional)').fill('4000');
    await flag.getByText('Closed', { exact: true }).click();
    await flag.getByRole('button', { name: 'Send to owner' }).click();
    await expect(flag.getByText(/Closed: It was 4,000/)).toBeVisible();

    await open('old');
    await owner.getByRole('button', { name: /Approve.* the ₹4,000 cash|Approve only the/ }).click();
    await expect(owner.getByText(/₹4,000 cash approved/)).toBeVisible();
    expect(now('old')).toBe('part_paid 4000 0 5500');
    await openTenant();
    await expect(card('old').getByText('₹5,500').first()).toBeVisible();
  });

  test('details and documents in one PDF, for the owner only', async () => {
    await owner.goto(`/owner/residents/${stay}`);
    const [file] = await Promise.all([
      owner.waitForEvent('download'),
      owner.getByRole('link', { name: 'Download PDF' }).click(),
    ]);
    expect(file.suggestedFilename()).toBe(`${NAME}.pdf`);
    expect(
      fs
        .readFileSync((await file.path())!)
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    expect(
      localSql(`select count(*) from public.audit_log where action = 'tenant.pdf_downloaded'
        and entity_id = '${stay}'`),
    ).toBe('1');
    for (const p of [warden, tenant]) {
      const res = await p.request.get(`/owner/residents/${stay}/pdf`);
      expect(res.headers()['content-type']).not.toContain('pdf');
    }
    expect(
      localSql(`select count(*) from public.audit_log where action = 'tenant.pdf_downloaded'
        and entity_id = '${stay}'`),
    ).toBe('1');
    // The warden can't open the owner's pages either, and never sees a sum.
    await warden.goto(`/owner/rent/${bills.now!.id}`);
    await expect(warden).toHaveURL(/\/warden$/);
  });

  test('collected, to approve and not paid add up to the bills', async () => {
    await owner.goto('/owner/rent');
    const n = async (label: string) => {
      const dd = owner.locator('dt', { hasText: label }).locator('xpath=following-sibling::dd');
      return Number((await dd.innerText()).replace(/\D/g, ''));
    };
    const billed = Number(
      (await owner.getByRole('main').locator('p.num.text-3xl').innerText()).replace(/\D/g, ''),
    );
    expect(billed).toBeGreaterThan(0);
    expect((await n('Collected')) + (await n('To approve')) + (await n('Not paid'))).toBe(billed);
    await noHorizontalScroll(owner);
  });
});
