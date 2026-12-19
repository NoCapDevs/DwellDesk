import { expect, test } from '@playwright/test';
import { digits, letters, newPhone, noHorizontalScroll, todayInKolkata } from './helpers';

// Fill this bed (roadmap 1.10). Spec: docs/specs/2026-12-20-fill-this-bed/spec.md

const plusDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test('a last day opens the bed → message opted-in enquiries → ask residents', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const owner = await newPhone(browser, 'owner');
  // WhatsApp opens outside the app; keep the test offline.
  await owner.context().route('https://wa.me/**', (r) => r.fulfill({ body: 'ok' }));
  const name = `Ira${letters(1).toUpperCase()}${letters(4)} Menon`;

  // Someone asked for bed alerts for a 2-share.
  await owner.goto('/owner/enquiries');
  await expect(owner.getByTestId('enquiry-link')).toHaveText(/\/e\/[\w-]{22}$/);
  const desk = new URL((await owner.getByTestId('enquiry-link').textContent())!.trim()).pathname;
  const visitor = await newPhone(browser);
  await visitor.goto(desk);
  await visitor.getByRole('button', { name: 'I’m interested' }).click();
  await visitor.getByLabel('Your name').fill(name);
  await visitor.getByLabel('Mobile number').fill(`98${digits(8)}`);
  await visitor.locator('label', { hasText: '2-share' }).click();
  await visitor.locator('fieldset', { hasText: 'Moving in' }).locator('label').first().click();
  await visitor.locator('label', { hasText: 'Morning' }).click();
  await visitor.getByText(/Send me WhatsApp messages when a bed opens/).click();
  await visitor.getByRole('button', { name: 'Send' }).click();
  await expect(visitor.getByText(/^Thanks, /)).toBeVisible();

  // The owner sets a resident's last day: the bed is opening.
  await owner.goto('/owner/beds');
  const bed = owner.getByRole('button', { name: /, Occupied/ }).first();
  const [, room, label] = /^Room (\S+) bed (\S+),/.exec((await bed.getAttribute('aria-label'))!)!;
  await bed.click();
  await owner.getByRole('button', { name: 'Set leaving date' }).click();
  const lastDay = plusDays(todayInKolkata(), 20);
  await owner.getByLabel('Last day in the bed').fill(lastDay);
  await owner.getByRole('button', { name: 'Save leaving date' }).click();
  await expect(owner.getByText(/^Leaving /).first()).toBeVisible();

  // Home lists opening beds; the bed itself links to Fill this bed.
  await owner.goto('/owner');
  await expect(owner.getByRole('heading', { name: 'Opening beds' })).toBeVisible();
  await owner.goto('/owner/beds');
  await owner.getByRole('button', { name: new RegExp(`^Room ${room} bed ${label},`) }).click();
  await owner.getByRole('link', { name: 'Fill this bed' }).click();
  await expect(owner.getByRole('heading', { name: `Room ${room} · ${label}` })).toBeVisible();
  await noHorizontalScroll(owner);

  // Message the person who asked; it shows Sent.
  const popup = owner.waitForEvent('popup');
  await owner.getByRole('link', { name: `WhatsApp ${name}` }).click();
  const wa = await popup;
  expect(decodeURIComponent(wa.url())).toContain(`Hi ${name.split(' ')[0]}! A 2-share opens at`);
  await wa.close();
  await expect(
    owner.locator('section', { hasText: name }).getByText('Sent', { exact: true }),
  ).toBeVisible();
  await owner.reload();
  await expect(owner.getByRole('link', { name: `WhatsApp ${name}` })).toHaveCount(0);

  // Ask residents for a referral with ₹500 off.
  await owner.getByText('₹500 off', { exact: true }).click();
  await expect(owner.getByTestId('referral-message')).toContainText(
    'If they move in, you get ₹500 off next month’s rent.',
  );
  const share = owner.waitForEvent('popup');
  await owner.getByRole('link', { name: 'Share on WhatsApp' }).click();
  await (await share).close();
  await expect(async () => {
    await owner.reload();
    await expect(owner.getByText(/Asked once, last on .* \(₹500 off\)/)).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 15_000 });

  for (const p of [owner, visitor]) await p.context().close();
});
