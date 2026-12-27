import { expect, test } from '@playwright/test';
import {
  digits,
  idPhoto,
  letters,
  newPhone,
  noHorizontalScroll,
  phone as phoneOptions,
  sendAndEnterCode,
} from './helpers';

// Resident page behind sign-in (roadmap 1.16). Spec: docs/specs/2026-12-20-resident-page/spec.md

const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

async function codeFor(email: string, since: number): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const s = (await (
      await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json()) as { messages: { ID: string; Created: string }[] };
    const m = s.messages.find((x) => Date.parse(x.Created) >= since);
    if (m) {
      const t = (
        (await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as {
          Text: string;
        }
      ).Text;
      const code = /\b(\d{6})\b/.exec(t)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('no code');
}

test('a resident joins, signs in later, sends a payment screenshot and gives notice with a code', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const owner = await newPhone(browser, 'owner');
  const name = `Meera${letters(1).toUpperCase()}${letters(4)} Iyer`;
  const first = name.split(' ')[0]!;
  const email = `meera-${letters(6)}@example.test`;

  await owner.goto('/owner/beds');
  await owner
    .getByRole('button', { name: /, Empty$/ })
    .first()
    .click();
  await owner.getByLabel('Tenant’s name').fill(name);
  await owner.getByRole('button', { name: 'Create joining link' }).click();
  await expect(owner.getByTestId('join-link')).toHaveText(/^https?:\/\/.+\/j\/[\w-]{43}$/);
  const link = (await owner.getByTestId('join-link').textContent())!.trim();

  const tenant = await newPhone(browser);
  await tenant.goto(new URL(link).pathname);
  await tenant.getByRole('link', { name: 'Looks good, let’s go' }).click();
  await sendAndEnterCode(tenant, email, 'Sign in');
  await tenant.getByLabel('Mobile number').fill(`98${digits(8)}`);
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.getByLabel('Their name').fill('Lakshmi Iyer');
  await tenant.getByText('Mother', { exact: true }).click();
  await tenant.getByLabel('Their mobile').fill(`97${digits(8)}`);
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.locator('input[name=idFile]').setInputFiles(await idPhoto(tenant));
  await tenant.getByRole('button', { name: 'Continue' }).click();
  await tenant.getByLabel(/house rules/).check();
  await tenant.getByLabel(/can keep my details/).check();
  // WhatsApp is their own choice: not ticked for them.
  const whatsapp = tenant.getByRole('checkbox', { name: /on WhatsApp/ });
  await expect(whatsapp).not.toBeChecked();
  await whatsapp.check();
  await noHorizontalScroll(tenant);
  await tenant.getByRole('button', { name: 'Join' }).click();
  await expect(tenant.getByRole('heading', { name: `You’re in, ${first}!` })).toBeVisible();
  await tenant.getByRole('link', { name: 'Open my page' }).click();
  await expect(tenant).toHaveURL(/\/me$/);
  await expect(tenant.getByRole('heading', { name: `Hi ${first}` })).toBeVisible();
  const messages = tenant.getByRole('switch', { name: /on WhatsApp/ });
  await expect(messages).toBeChecked();
  await messages.click();
  await expect(messages).not.toBeChecked();
  await tenant.reload();
  await expect(messages).not.toBeChecked();
  const signedInAt = Date.now();
  const session = await tenant.context().storageState();
  await tenant.context().close();

  // Later, on the same phone: the app opens on their page.
  const later = await (
    await browser.newContext({ ...phoneOptions, storageState: session })
  ).newPage();
  await later.goto('/');
  await expect(later).toHaveURL(/\/me$/);
  await expect(later.getByRole('heading', { name: `Hi ${first}` })).toBeVisible();
  await expect(later.getByText('Security deposit').first()).toBeVisible();
  await noHorizontalScroll(later);

  // They send a screenshot for the deposit.
  const deposit = later.getByRole('group', { name: 'Security deposit' });
  await deposit.locator('input[type=file]').setInputFiles(await idPhoto(later));
  await deposit.getByRole('button', { name: 'Send for approval' }).click();
  await expect(later.getByText('Sent. The owner will check it.')).toBeVisible();

  // Notice needs a code from their email. Just after sign-in, the one-a-minute limit says so.
  await later.getByText('Give notice').click();
  if (Date.now() - signedInAt < 50_000) {
    await later.getByRole('button', { name: 'Send notice' }).click();
    await expect(later.getByText(/Wait \d+ seconds?/)).toBeVisible();
    await later.waitForTimeout(62_000 - (Date.now() - signedInAt));
  }
  const since = Date.now() - 1000;
  await later.getByRole('button', { name: 'Send notice' }).click();
  await expect(later.getByText('We sent a 6-digit code to your email')).toBeVisible();
  await later.getByLabel('Code from your email').fill('000000');
  await later.getByRole('button', { name: 'Confirm notice' }).click();
  await expect(later.getByText(/That code isn’t right/).first()).toBeVisible();
  await later.getByLabel('Code from your email').fill(await codeFor(email, since));
  await later.getByRole('button', { name: 'Confirm notice' }).click();
  await expect(later.getByText(/Waiting for your PG to confirm/)).toBeVisible();

  // Staff still land on their own home.
  await owner.goto('/me');
  await expect(owner).toHaveURL(/\/owner$/);

  for (const p of [owner, later]) await p.context().close();
});
