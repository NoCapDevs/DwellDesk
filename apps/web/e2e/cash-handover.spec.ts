import { expect, test } from '@playwright/test';
import { newPhone, noHorizontalScroll } from './helpers';

// Cash handover report (roadmap 1.13). Spec: docs/specs/2026-12-20-cash-handover/spec.md

test('warden hands over cash for three residents → owner confirms all', async ({ browser }) => {
  test.setTimeout(90_000);
  const warden = await newPhone(browser, 'warden');
  const owner = await newPhone(browser, 'owner');

  await warden.goto('/warden/cash');
  await warden.getByText('Hand over several at once').click();
  await warden.getByRole('button', { name: 'Hand over to owner' }).click();
  await expect(warden.getByText('Add at least one payment')).toBeVisible();

  // Three residents, distinct amounts; a fourth row left empty.
  const residents: string[] = [];
  for (const i of [1, 2, 3]) {
    const select = warden.getByLabel(`Payment ${i} resident`);
    await select.selectOption({ index: i });
    residents.push((await select.locator('option:checked').textContent())!.split(' · ')[0]!.trim());
    if (i === 3) await warden.getByRole('button', { name: 'Add a row' }).click();
  }
  await warden.getByLabel('Payment 1 amount in rupees').fill('1,234');
  await warden.getByLabel('Payment 2 amount in rupees').fill('2345');
  await warden.getByLabel('Payment 3 amount in rupees').fill('3456');
  await expect(warden.getByLabel('Payment 4 resident')).toBeVisible();
  // No totals for wardens.
  await expect(warden.getByText('₹7,035')).toHaveCount(0);
  await noHorizontalScroll(warden);
  await warden.getByRole('button', { name: 'Hand over to owner' }).click();
  await expect(warden.getByText('Sent 3 payments to the owner for OK')).toBeVisible();
  await expect(warden.getByRole('heading', { name: 'Your handovers' })).toBeVisible();
  await expect(warden.getByText('Waiting for OK').first()).toBeVisible();
  await expect(warden.getByText('₹7,035')).toHaveCount(0);

  // The owner sees one card with the total and confirms all.
  await owner.goto('/owner');
  await owner.getByText(/^Cash from .*: ₹7,035$/).click();
  const card = owner.getByRole('group', { name: /^Cash from / }).filter({ hasText: '₹7,035' });
  for (const name of residents) await expect(card.getByText(name)).toBeVisible();
  await noHorizontalScroll(owner);
  await card.getByRole('button', { name: 'Confirm all · ₹7,035' }).click();
  await expect(owner.getByText('Confirmed 3 payments')).toBeVisible();
  await expect(owner.getByRole('button', { name: 'Confirm all · ₹7,035' })).toHaveCount(0);

  // The warden sees it confirmed.
  await warden.reload();
  await expect(
    warden.locator('section', { hasText: 'Your handovers' }).getByText('Confirmed').first(),
  ).toBeVisible();

  for (const p of [warden, owner]) await p.context().close();
});
