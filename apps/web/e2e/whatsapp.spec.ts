import { createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { digits, newPhone, noHorizontalScroll } from './helpers';

// WhatsApp assistant week 1 (roadmap 1.23). Spec: docs/specs/2026-12-20-whatsapp-assistant/spec.md
// Local values from apps/web/.env.local and supabase/seed.sql.
const APP_SECRET = process.env.WA_APP_SECRET ?? 'local-dev-wa-app-secret';
const VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN ?? 'local-dev-wa-verify-token';

/** Posts what Meta would send when `from` messages `text` to the DwellDesk number. */
async function waMessage(
  page: Page,
  from: string,
  text: string,
  opts: { id?: string; secret?: string } = {},
) {
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              messages: [
                {
                  id: opts.id ?? `wamid.e2e${digits(12)}`,
                  from,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: 'text',
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const sig =
    'sha256=' +
    createHmac('sha256', opts.secret ?? APP_SECRET)
      .update(body)
      .digest('hex');
  return page.request.post('/api/wa/webhook', {
    data: body,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
  });
}

/** Opens the WhatsApp page from the Account menu and clears any link left by an earlier run. */
async function openWhatsApp(page: Page, home: string) {
  await page.goto(home);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'WhatsApp', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'WhatsApp' })).toBeVisible();
  const mine = page.getByRole('group', { name: 'Your WhatsApp' });
  if (await mine.getByRole('button', { name: 'Unlink my number' }).isVisible()) {
    await mine.getByRole('button', { name: 'Unlink my number' }).click();
  }
  await expect(mine.getByText('Not connected')).toBeVisible();
}

async function connect(page: Page): Promise<string> {
  const mine = page.getByRole('group', { name: 'Your WhatsApp' });
  await mine.getByRole('button', { name: 'Connect WhatsApp' }).click();
  await expect(mine.getByTestId('wa-code')).toHaveText(/^LINK \d{6}$/);
  const message = (await mine.getByTestId('wa-code').textContent())!.trim();
  await expect(mine.getByRole('link', { name: 'Open WhatsApp' })).toHaveAttribute(
    'href',
    `https://wa.me/919000000000?text=${encodeURIComponent(message)}`,
  );
  return message;
}

test('owner and warden connect WhatsApp with a code; owner unlinks', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await newPhone(browser, 'owner');
  const warden = await newPhone(browser, 'warden');
  const ownerNumber = `9198${digits(8)}`;
  const wardenNumber = `9197${digits(8)}`;

  // Meta's webhook checks.
  const ok = await owner.request.get(
    `/api/wa/webhook?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=4242`,
  );
  expect(await ok.text()).toBe('4242');
  expect(
    (
      await owner.request.get(
        '/api/wa/webhook?hub.mode=subscribe&hub.verify_token=no&hub.challenge=1',
      )
    ).status(),
  ).toBe(403);
  expect((await waMessage(owner, ownerNumber, 'hi', { secret: 'wrong' })).status()).toBe(401);

  // Owner: code → sent from their WhatsApp → connected.
  await openWhatsApp(owner, '/owner');
  await noHorizontalScroll(owner);
  const ownerCode = await connect(owner);
  const id = `wamid.e2e${digits(12)}`;
  expect((await waMessage(owner, ownerNumber, ownerCode, { id })).status()).toBe(200);
  expect((await waMessage(owner, ownerNumber, ownerCode, { id })).status()).toBe(200); // Meta retry
  const mine = owner.getByRole('group', { name: 'Your WhatsApp' });
  await expect(async () => {
    await owner.reload();
    await expect(mine.getByText(`Number ending ${ownerNumber.slice(-3)}`)).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });

  // STOP and START turn the alerts off and on.
  for (const [word, shown] of [
    ['STOP', /Alerts are off/],
    ['start', /Send STOP on WhatsApp/],
  ] as const) {
    expect((await waMessage(owner, ownerNumber, word)).status()).toBe(200);
    await expect(async () => {
      await owner.reload();
      await expect(mine.getByText(shown)).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  }

  // Something for the owner to check: recording it still works with alerts going out.
  await warden.goto('/warden/cash');
  await warden.getByRole('combobox', { name: /^Resident/ }).selectOption({ index: 1 });
  await warden.getByLabel('Amount received').fill('1111');
  await warden.getByRole('button', { name: 'Send to owner' }).click();
  await expect(warden.getByText('Sent to the owner for OK')).toBeVisible();

  // Warden: their own number in the warden slot.
  await openWhatsApp(warden, '/warden');
  const wardenCode = await connect(warden);
  expect((await waMessage(warden, wardenNumber, wardenCode)).status()).toBe(200);
  const wardenSlot = owner.getByRole('group', { name: 'Warden’s WhatsApp' });
  await expect(async () => {
    await owner.reload();
    await expect(wardenSlot.getByText(`Number ending ${wardenNumber.slice(-3)}`)).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });

  // The owner unlinks the warden, then their own number.
  await wardenSlot.getByRole('button', { name: 'Unlink warden’s number' }).click();
  await expect(wardenSlot.getByText('Not connected')).toBeVisible();
  await mine.getByRole('button', { name: 'Unlink my number' }).click();
  await expect(mine.getByText('Not connected')).toBeVisible();
  await warden.reload();
  await expect(
    warden.getByRole('group', { name: 'Your WhatsApp' }).getByText('Not connected'),
  ).toBeVisible();
  await noHorizontalScroll(owner);
});
