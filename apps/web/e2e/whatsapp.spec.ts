import { execFile, execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv, promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { digits, newPhone, noHorizontalScroll, sendAndEnterCode, WARDEN } from './helpers';

// WhatsApp assistant (roadmap 1.23). Spec: docs/specs/2026-12-26-wa-task-1-tables/spec.md
// Local values from apps/web/.env.local and supabase/seed.sql.
const APP_SECRET = process.env.WA_APP_SECRET ?? 'local-dev-wa-app-secret';
const VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN ?? 'local-dev-wa-verify-token';
const WEBHOOK_KEY = 'local-dev-wa-webhook-key-0123456789abcdef';
const WORK_KEY = 'local-dev-wa-work-key-0123456789abcdef';

/** The seed owner's two PGs. */
const KORAMANGALA = '44444444-4444-7444-8444-444444444441';
const HSR = '44444444-4444-7444-8444-444444444442';

/** Runs SQL on the local test database, for what only Meta could cause. */
const localSql = (sql: string) =>
  execFileSync('docker', ['exec', 'supabase_db_dwelldesk', 'psql', '-U', 'postgres', '-Atc', sql])
    .toString()
    .trim();

/** The same on its own connection, without waiting: for two things at the same moment. */
const localSqlSoon = async (sql: string) =>
  (
    await promisify(execFile)('docker', [
      ...['exec', 'supabase_db_dwelldesk', 'psql', '-U', 'postgres', '-qAtc', sql],
    ])
  ).stdout.trim();

/** Saves a message without answering it, as if the app stopped right after receiving it. */
async function leaveWaiting(page: Page, from: string, text: string) {
  const env = parseEnv(fs.readFileSync(path.join(import.meta.dirname, '../.env.local'), 'utf8'));
  const res = await page.request.post(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/wa_receive`, {
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
    data: {
      p_key: WEBHOOK_KEY,
      p_messages: [{ id: `wamid.e2e${digits(12)}`, from, kind: 'text', body: text }],
    },
  });
  expect(await res.json()).toBe(1);
}

/** Posts what Meta would send when `from` messages `text` to the DwellDesk number. */
async function waMessage(
  page: Page,
  from: string,
  text: string,
  opts: { id?: string; secret?: string; tap?: boolean } = {},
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
                  ...(opts.tap
                    ? {
                        type: 'interactive',
                        interactive: { type: 'list_reply', list_reply: { id: text, title: 'x' } },
                      }
                    : { type: 'text', text: { body: text } }),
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

/** Sends `text`, or taps the button with that id, and returns the reply. */
async function askWa(page: Page, from: string, text: string, tap = false): Promise<string> {
  const id = `wamid.e2e${digits(12)}`;
  expect((await waMessage(page, from, text, { id, tap })).status()).toBe(200);
  const reply = () =>
    localSql(`select r.body from wa_messages r join wa_messages m on m.id = r.reply_to
      where m.wa_message_id = '${id}'`);
  await expect.poll(reply, { timeout: 15_000 }).not.toBe('');
  return reply();
}
const rupees = (text: string) => text.match(/₹[\d,]+/g) ?? [];
/** The figure shown above `label` in a card. */
const figure = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator('xpath=preceding-sibling::p').innerText();

/** Opens the WhatsApp page from the Account menu. */
async function openWhatsApp(page: Page, home: string) {
  await page.goto(home);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'WhatsApp', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'WhatsApp' })).toBeVisible();
}

/** Clears a phone left connected by an earlier run. */
async function startUnlinked(page: Page) {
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

test('owner connects, chooses a warden who connects, then stops both', async ({ browser }) => {
  test.setTimeout(180_000);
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
  const forged = `wamid.e2e${digits(12)}`;
  expect(
    (await waMessage(owner, ownerNumber, 'hi', { id: forged, secret: 'wrong' })).status(),
  ).toBe(401);
  expect(localSql(`select count(*) from wa_messages where wa_message_id = '${forged}'`)).toBe('0');

  // Owner: code → sent from their WhatsApp → connected.
  await openWhatsApp(owner, '/owner');
  await startUnlinked(owner);
  const slot = owner
    .getByRole('group', { name: 'Warden on WhatsApp' })
    .getByRole('group', { name: 'Ramesh (Warden)' });
  const stop = slot.getByRole('button', { name: 'Stop WhatsApp for this warden' });
  if (await stop.isVisible()) await stop.click();
  await expect(slot.getByRole('button', { name: 'Choose this warden' })).toBeVisible();
  await noHorizontalScroll(owner);

  // The home page asks people who never connected; "Not now" hides it, also after a reload.
  localSql('update wa_identities set disconnected_at = null');
  const ask = (page: Page) => page.getByRole('region', { name: 'Connect your WhatsApp' });
  await owner.goto('/owner');
  await expect(ask(owner)).toBeVisible();
  await noHorizontalScroll(owner);
  await ask(owner).getByRole('button', { name: 'Not now' }).click();
  await expect(ask(owner)).toHaveCount(0);
  await owner.reload();
  await expect(owner.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(ask(owner)).toHaveCount(0);

  // An old code says so and offers a new one. The QR code is for computers.
  const late = await owner.context().newPage();
  await late.clock.install();
  await openWhatsApp(late, '/owner');
  await connect(late);
  const qr = late.getByRole('img', { name: 'QR code that opens WhatsApp with your code' });
  await expect(qr).toBeHidden();
  await late.setViewportSize({ width: 1280, height: 800 });
  await expect(qr).toBeVisible();
  await late.clock.fastForward('10:01');
  await expect(late.getByText('That code has expired. Make a new one.')).toBeVisible();
  await expect(late.getByRole('button', { name: 'Make a new code' })).toBeVisible();
  await late.close();

  await openWhatsApp(owner, '/owner');
  const ownerCode = await connect(owner);
  const id = `wamid.e2e${digits(12)}`;
  expect((await waMessage(owner, ownerNumber, ownerCode, { id })).status()).toBe(200);
  expect((await waMessage(owner, ownerNumber, ownerCode, { id })).status()).toBe(200); // Meta retry
  const mine = owner.getByRole('group', { name: 'Your WhatsApp' });
  // No reload: the page notices by itself.
  await expect(mine.getByText(`Number ending ${ownerNumber.slice(-3)}`)).toBeVisible({
    timeout: 15_000,
  });

  // STOP and START turn the alerts off and on.
  const alerts = mine.getByRole('switch', { name: 'Message me when something needs me' });
  for (const [word, checked] of [
    ['STOP', false],
    ['start', true],
  ] as const) {
    expect((await waMessage(owner, ownerNumber, word)).status()).toBe(200);
    await expect(async () => {
      await owner.reload();
      await expect(alerts).toBeChecked({ checked, timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  }

  // What someone types is understood, recorded and answered.
  const words = `wamid.e2e${digits(12)}`;
  expect((await waMessage(owner, ownerNumber, 'Baaki??', { id: words })).status()).toBe(200);
  await expect
    .poll(() => localSql(`select matched_as from wa_messages where wa_message_id = '${words}'`))
    .toBe('rent_due');
  expect(
    localSql(`select r.body from wa_messages r join wa_messages m on m.id = r.reply_to
      where m.wa_message_id = '${words}'`),
  ).toContain('· Rent due');

  // A message left waiting is answered when the scheduler wakes the app.
  const wake = (key: string) =>
    owner.request.post('/api/wa/work', { headers: { 'x-wa-work-key': key } });
  expect((await wake('wrong')).status()).toBe(403);
  await leaveWaiting(owner, ownerNumber, 'STOP');
  expect((await wake(WORK_KEY)).status()).toBe(202);
  await expect
    .poll(
      () =>
        localSql(`select r.body from wa_messages r join wa_messages m on m.id = r.reply_to
          where m.wa_id = '${ownerNumber}' order by m.seq desc limit 1`),
      { timeout: 15_000 },
    )
    .toContain('Alerts are off');
  expect((await waMessage(owner, ownerNumber, 'START')).status()).toBe(200);

  // Something for the owner to check: recording it still works with alerts going out.
  await warden.goto('/warden/cash');
  await warden.getByRole('combobox', { name: /^Resident/ }).selectOption({ index: 1 });
  await warden.getByLabel('Amount received').fill('1111');
  await warden.getByRole('button', { name: 'Send to owner' }).click();
  await expect(warden.getByText('Sent to the owner for OK')).toBeVisible();

  // The figures on WhatsApp are the figures on the web, at this moment.
  await owner.goto('/owner/rent');
  const rentDue = await askWa(owner, ownerNumber, 'rent due');
  expect(rupees(rentDue)[0]).toBe(await figure(owner, 'Still due'));
  const owes = owner.getByRole('region', { name: 'Who owes' }).getByRole('listitem');
  await expect(owes.first()).toBeVisible();
  const webAmounts = rupees((await owes.allInnerTexts()).join('\n'));
  expect(rupees(rentDue).slice(1)).toEqual(webAmounts.slice(0, 10));
  const today = await askWa(owner, ownerNumber, 'hi');
  expect(today).toContain(`Collected this month: ${await figure(owner, 'Collected this month')}`);
  const overdue = await figure(owner, 'Late');
  if (overdue === '₹0') expect(today).not.toContain('Late:');
  else expect(today).toMatch(new RegExp(`Late: .*, ${overdue}`));
  const held = owner.getByRole('region', { name: 'Cash with warden' });
  await expect(held).toBeVisible();
  await noHorizontalScroll(owner);
  expect(rupees(await askWa(owner, ownerNumber, 'cash with warden'))).toEqual(
    rupees(await held.innerText()),
  );
  // So does the morning check, which works the website's figures out again in the database.
  const inCheck = (sql: string) =>
    localSql(`select ${sql} from wa_messages m join wa_identities i on i.id = m.identity_id
      where m.wa_message_id = '${words}'`);
  expect(inCheck('wa_figure_differences(m.property_id, i.user_id)')).toBe('[]');
  const figures = JSON.parse(inCheck('wa_web_figures(m.property_id, i.user_id)')) as Record<
    string,
    number
  >;
  for (const [key, label] of [
    ['owed', 'Still due'],
    ['collected', 'Collected this month'],
    ['overdue', 'Late'],
  ] as const)
    expect(Number((await figure(owner, label)).replace(/\D/g, '')) * 100).toBe(figures[key]);
  await owner.goto('/owner/beds');
  const empty = await figure(owner, 'Empty');
  expect(empty).toBe(String(figures.empty));
  expect(await askWa(owner, ownerNumber, 'khali bed')).toContain(
    empty === '0' ? 'No empty beds' : `· ${empty} empty bed`,
  );
  const openComplaints =
    localSql(`select count(*) from complaints c join wa_messages m on m.property_id = c.property_id
     where m.wa_message_id = '${words}' and c.status <> 'fixed'`);
  expect(await askWa(owner, ownerNumber, 'complaints')).toContain(
    openComplaints === '0' ? 'No open complaints' : `· ${openComplaints} open complaint`,
  );
  expect(await askWa(owner, ownerNumber, 'approvals')).toMatch(/\d+ waiting\. Tap one to see it/);

  // Meta refuses the owner's number: the alert shows on their home page instead.
  const alert = localSql(
    `update wa_messages set send_status = 'queued', stuck = true, error = '131026', next_try_at = now() + interval '1 day'
     where kind = 'alert' and wa_id = '${ownerNumber}' and template = 'cash_approval' returning about_id`,
  ).split('\n')[0]!;
  expect(alert).toMatch(/^[0-9a-f-]{36}$/);
  await owner.goto('/owner');
  const missed = owner.getByRole('region', { name: '1 alert didn’t reach your WhatsApp' });
  await expect(missed.getByText('This number can’t get WhatsApp messages')).toBeVisible();
  await expect(missed.getByRole('link', { name: /Payment from .* to check/ })).toBeVisible();
  await noHorizontalScroll(owner);
  // Dealt with: it goes.
  localSql(`update payments set status = 'rejected', reject_reason = 'e2e', decided_at = now(),
     decided_by = '11111111-1111-7111-8111-111111111111' where id = '${alert}'`);
  await owner.reload();
  await expect(owner.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(missed).toHaveCount(0);
  await openWhatsApp(owner, '/owner');

  // Warden: nothing to connect until the owner chooses them.
  await openWhatsApp(warden, '/warden');
  await startUnlinked(warden);
  const wardenMine = warden.getByRole('group', { name: 'Your WhatsApp' });
  await expect(wardenMine.getByText(/Ask the owner to choose you/)).toBeVisible();
  await slot.getByRole('button', { name: 'Choose this warden' }).click();
  await expect(slot.getByText('Waiting for them to connect their phone.')).toBeVisible();
  await noHorizontalScroll(owner);
  // Their home page tells them they were chosen.
  await warden.goto('/warden');
  await noHorizontalScroll(warden);
  await ask(warden).getByRole('link', { name: 'Connect' }).click();
  const wardenCode = await connect(warden);
  expect((await waMessage(warden, wardenNumber, wardenCode)).status()).toBe(200);
  await expect(wardenMine.getByText(`Number ending ${wardenNumber.slice(-3)}`)).toBeVisible({
    timeout: 15_000,
  });
  await warden.goto('/warden');
  await expect(warden.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(ask(warden)).toHaveCount(0);
  await expect(async () => {
    await owner.reload();
    await expect(slot.getByText(`Number ending ${wardenNumber.slice(-3)}`)).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });

  // The warden sees what each resident owes, on the web and on WhatsApp, and never a total.
  await owner.goto('/owner/rent');
  const ownerAmounts = rupees((await owes.allInnerTexts()).join('\n'));
  const total = await figure(owner, 'Still due');
  await warden.getByRole('link', { name: /residents? owes? rent/ }).click();
  await expect(warden.getByRole('heading', { name: 'Rent due' })).toBeVisible();
  await noHorizontalScroll(warden);
  const wardenPage = await warden.getByRole('main').innerText();
  expect(rupees(wardenPage)).toEqual(ownerAmounts);
  if (ownerAmounts.length > 1) expect(wardenPage).not.toContain(total);
  const wardenRent = await askWa(warden, wardenNumber, 'rent due');
  expect(rupees(wardenRent)).toEqual(ownerAmounts.slice(0, 10));
  if (ownerAmounts.length > 1) expect(wardenRent).not.toContain(total);
  for (const typed of ['total collection', 'today'])
    expect(rupees(await askWa(warden, wardenNumber, typed)), typed).toEqual([]);
  expect(await askWa(warden, wardenNumber, 'approvals')).toContain('Only the owner can do this');

  // Cash typed on WhatsApp is asked about first, and saved once, whatever is tapped.
  const [tenancy, resident] = localSql(`select b.tenancy_id, b.tenant_name from bed_status b
    where b.property_id = '${KORAMANGALA}' and b.tenancy_id is not null and 1 = (select count(*)
      from bed_status o where o.property_id = b.property_id and o.tenant_name = b.tenant_name)
    order by b.tenant_name limit 1`).split('|') as [string, string];
  const amount = 2000 + Number(digits(3));
  const saved = () =>
    localSql(`select count(*) from payments where tenancy_id = '${tenancy}'
      and amount = ${amount * 100} and method = 'cash' and status = 'pending'`);
  const before = Number(saved());
  /** Types it, and returns the buttons that came with the question. */
  const askCash = async () => {
    const question = await askWa(warden, wardenNumber, `cash ${amount} ${resident}`);
    expect(question).toContain(`₹${amount.toLocaleString('en-IN')} cash from`);
    const id =
      localSql(`select a.id from wa_pending_actions a join wa_messages m on m.id = a.asked_by
      where m.wa_id = '${wardenNumber}' order by a.created_at desc limit 1`);
    return { id, confirm: `do:${id}@${KORAMANGALA}`, cancel: `no:${id}@${KORAMANGALA}` };
  };
  const cash = await askCash();
  expect(await askWa(warden, wardenNumber, 'haan')).toContain('Tap Confirm to save it');
  expect(Number(saved())).toBe(before);
  const taps = await Promise.all([1, 2].map(() => askWa(warden, wardenNumber, cash.confirm, true)));
  expect(taps.filter((t) => t.includes('Saved: ₹'))).toHaveLength(1);
  expect(taps.filter((t) => t.includes('Already saved at'))).toHaveLength(1);
  expect(Number(saved())).toBe(before + 1);
  await warden.goto('/warden/cash');
  await expect(
    warden.getByText(`₹${amount.toLocaleString('en-IN')}`, { exact: false }).first(),
  ).toBeVisible();

  const second = await askCash();
  expect(await askWa(warden, wardenNumber, second.cancel, true)).toContain('Cancelled');
  expect(await askWa(warden, wardenNumber, second.confirm, true)).toContain('was cancelled');
  const third = await askCash();
  localSql(`update wa_pending_actions set expires_at = now() where id = '${third.id}'`);
  expect(await askWa(warden, wardenNumber, third.confirm, true)).toContain('has expired');
  expect(Number(saved())).toBe(before + 1);

  // Two taps handled at the same moment by two connections.
  const fourth = await askCash();
  const old = localSql(`select id from wa_messages where wa_id = '${wardenNumber}'
    and direction = 'in' and property_id = '${KORAMANGALA}' order by seq desc limit 2`).split('\n');
  expect(old).toHaveLength(2);
  const race = await Promise.all(
    old.map((m) =>
      localSqlSoon(`begin; update wa_messages set work_status = 'working' where id = '${m}';
        select wa_run_action('${WEBHOOK_KEY}', '${m}', '${fourth.id}', true) ->> 'status';
        select pg_sleep(1); update wa_messages set work_status = 'done' where id = '${m}'; commit;`),
    ),
  );
  expect(race.sort()).toEqual(['already_saved', 'saved']);
  expect(Number(saved())).toBe(before + 2);

  // The owner approves one on WhatsApp; the web has the receipt and says where it was done.
  const [one, two] = localSql(`select id from payments where tenancy_id = '${tenancy}'
    and amount = ${amount * 100} and status = 'pending' order by created_at desc limit 2`).split(
    '\n',
  ) as [string, string];
  const status = (id: string) => localSql(`select status from payments where id = '${id}'`);
  const button = (kind: string, id: string) => `${kind}:payment:${id}@${KORAMANGALA}`;
  expect(await askWa(warden, wardenNumber, button('approve', one), true)).toContain(
    'Only the owner',
  );
  expect(await askWa(owner, ownerNumber, button('see', one), true)).toContain('Entered by');
  expect(await askWa(owner, ownerNumber, button('back', one), true)).toContain('Why?');
  expect(status(one)).toBe('pending');
  expect(await askWa(owner, ownerNumber, button('approve', one), true)).toContain('Approved: ₹');
  expect(status(one)).toBe('confirmed');
  expect(await askWa(owner, ownerNumber, button('approve', one), true)).toMatch(
    /Approved by you on WhatsApp, .* Nothing changed/,
  );
  await owner.goto(`/owner/rent/receipt/${one}`);
  await expect(owner.getByText(/R-\d{4}/).first()).toBeVisible();
  await owner.goto('/owner/rent');
  const person = owner.getByRole('button', { name: new RegExp(resident) }).first();
  if (!(await person.isVisible())) await owner.getByText(/^Paid up/).click();
  await person.click();
  await expect(
    owner
      .getByRole('dialog')
      .getByText(/^Approved by \S+ via WhatsApp, /)
      .first(),
  ).toBeVisible();
  await noHorizontalScroll(owner);

  // Approved by mistake: undone on the web. The receipt, WhatsApp and the warden all know.
  const sheet = owner.getByRole('dialog');
  await sheet
    .getByRole('button', { name: `Undo ₹${amount.toLocaleString('en-IN')}, ` })
    .first()
    .click();
  await sheet.getByRole('button', { name: 'Undo payment' }).click();
  await expect(sheet.getByText('Say why it isn’t accepted')).toBeVisible();
  await noHorizontalScroll(owner);
  expect(status(one)).toBe('confirmed');
  await sheet.getByLabel('Why?').fill('Typed the wrong amount');
  await sheet.getByRole('button', { name: 'Undo payment' }).click();
  await expect(sheet.getByText('Typed the wrong amount')).toBeVisible();
  expect(status(one)).toBe('rejected');
  await owner.goto(`/owner/rent/receipt/${one}`);
  await expect(owner.getByText(/cancelled/i).first()).toBeVisible();
  expect(await askWa(owner, ownerNumber, button('see', one), true)).toContain(
    'Sent back by you on the web',
  );
  expect(
    localSql(`select count(*) from wa_messages where template = 'cash_sent_back'
      and about_id = '${one}'`),
  ).toBe('1');

  // Approved on the web and on WhatsApp at the same moment: one of them does it.
  const ownerMsg = localSql(`select id from wa_messages where wa_id = '${ownerNumber}'
    and direction = 'in' and property_id = '${KORAMANGALA}' order by seq desc limit 1`);
  const asOwner = `select set_config('request.jwt.claims',
    '{"sub":"11111111-1111-7111-8111-111111111111","role":"authenticated"}', true);`;
  const [web, wa] = await Promise.all([
    localSqlSoon(`begin; ${asOwner} select decide_payment('${two}', true);
      select pg_sleep(1); commit; select 'done';`).then(
      () => 'done',
      (e: Error) => (e.message.includes('already decided') ? 'handled' : e.message),
    ),
    localSqlSoon(`begin; update wa_messages set work_status = 'working' where id = '${ownerMsg}';
      select 'was ' || (wa_decide('${WEBHOOK_KEY}', '${ownerMsg}', 'payment', '${two}', 'approve', null) ->> 'status');
      select pg_sleep(1); update wa_messages set work_status = 'done' where id = '${ownerMsg}'; commit;`),
  ]);
  expect([web, /was (\w+)/.exec(wa)?.[1]].sort()).toEqual(['done', 'handled']);
  expect(status(two)).toBe('confirmed');
  expect(localSql(`select count(*) from receipts where payment_id = '${two}'`)).toBe('1');

  // A complaint marked fixed on WhatsApp.
  const note = `Geyser ${digits(6)}`;
  localSql(
    `begin; ${asOwner} select staff_raise_complaint('${tenancy}', 'plumbing', '${note}'); commit;`,
  );
  const complaint = localSql(`select id from complaints where note = '${note}'`);
  const fixed = `fixed:${complaint}@${KORAMANGALA}`;
  expect(await askWa(warden, wardenNumber, fixed, true)).toContain(`Mark “${note}”`);
  const question = localSql(
    `select a.id from wa_pending_actions a where a.details ->> 'complaint_id' = '${complaint}'`,
  );
  expect(await askWa(warden, wardenNumber, `do:${question}@${KORAMANGALA}`, true)).toContain(
    `Marked fixed: “${note}”`,
  );
  await warden.goto('/warden/complaints');
  await warden.getByText(/^Fixed \(/).click();
  await warden.getByRole('button', { name: new RegExp(note) }).click();
  await expect(warden.getByRole('dialog').getByText(/via WhatsApp, /)).toBeVisible();
  await noHorizontalScroll(warden);

  await warden.goto('/warden/beds');
  await warden.getByRole('button', { name: 'Rent due' }).click();
  await warden
    .getByRole('button', { name: /^Room .* bed / })
    .first()
    .click();
  await expect(warden.getByRole('dialog').getByText(/^Rent due ₹/)).toBeVisible();
  await noHorizontalScroll(warden);
  await openWhatsApp(warden, '/warden');
  await openWhatsApp(owner, '/owner');

  // The automatic messages: who gets them, and what their buttons do.
  const [tenant, residentNumber] = localSql(`select x.id, substr(x.phone, 2) from tenants x
    join tenancies t on t.tenant_id = x.id where t.id = '${tenancy}'`).split('|') as [
    string,
    string,
  ];
  const visitor = await newPhone(browser);
  try {
    // The resident turns them on, on their own page.
    localSql(`delete from wa_residents where tenant_id = '${tenant}'`);
    const home = `/t/${localSql(`select stay_token('${tenancy}', (select user_id from memberships
      where role = 'owner' and org_id = (select org_id from tenants where id = '${tenant}') limit 1))`)}`;
    const messages = visitor.getByRole('switch', { name: /on WhatsApp/ });
    await visitor.goto(home);
    await expect(messages).not.toBeChecked();
    await messages.click();
    await expect(messages).toBeChecked();
    await noHorizontalScroll(visitor);
    const queued = (template: string, about: string) =>
      localSql(`select count(*) from wa_messages where kind = 'alert' and template = '${template}'
        and about_id = '${about}'`);
    /** A fresh code for that message's View button. */
    const code = (template: string, about: string) =>
      localSql(`select wa_new_code(id) from wa_messages where kind = 'alert'
        and template = '${template}' and about_id = '${about}' order by seq desc limit 1`);
    const say = `Fan ${digits(6)}`;
    localSql(
      `begin; ${asOwner} select staff_raise_complaint('${tenancy}', 'plumbing', '${say}'); commit;`,
    );
    const fan = localSql(`select id from complaints where note = '${say}'`);
    const state = () => localSql(`select status, reopened from complaints where id = '${fan}'`);
    expect(queued('complaint_new', fan)).toBe('1');

    // Mark fixed is one tap; then the resident is asked, and says it isn't.
    const mark = `mark:${fan}@${KORAMANGALA}`;
    expect(await askWa(warden, wardenNumber, mark, true)).toContain(`Marked fixed: “${say}”`);
    expect(await askWa(warden, wardenNumber, mark, true)).toContain('Already saved at');
    expect(queued('complaint_fixed', fan)).toBe('1');
    await waMessage(visitor, residentNumber, `notfixed:${fan}@${KORAMANGALA}`, { tap: true });
    await expect.poll(state, { timeout: 15_000 }).toBe('open|1');
    expect(queued('complaint_new', fan)).toBe('2');

    // Typing gets a resident nothing but the link to their page, and isn't kept.
    // (Once a day, so forget an earlier run's.)
    localSql(`update wa_messages set created_at = now() - interval '2 days'
      where tenancy_id = '${tenancy}' and kind = 'reply'`);
    const typed = `wamid.e2e${digits(12)}`;
    await waMessage(visitor, residentNumber, 'rent due', { id: typed });
    await expect
      .poll(
        () =>
          localSql(`select m.work_status, m.matched_as, m.body is null, r.body is null, r.send_status
            from wa_messages m join wa_messages r on r.reply_to = m.id where m.wa_message_id = '${typed}'`),
        { timeout: 15_000 },
      )
      .toBe('done|resident|t|t|sent');

    // The warden's View button: only for them, and only signed in.
    const view = `/w/${code('complaint_new', fan)}`;
    await visitor.goto(view);
    await expect(visitor.getByRole('heading', { name: 'Sign in to see this' })).toBeVisible();
    await noHorizontalScroll(visitor);
    await owner.goto(view);
    await expect(
      owner.getByRole('heading', { name: 'This was sent to someone else' }),
    ).toBeVisible();
    await warden.goto(view);
    await expect(warden.getByRole('dialog').getByText(say)).toBeVisible();
    await noHorizontalScroll(warden);

    // Signing in from the button lands on the complaint, and the page works from there.
    await sendAndEnterCode(visitor, WARDEN, 'Sign in');
    await expect(visitor).toHaveURL(new RegExp(`/warden/complaints\\?open=${fan}$`));
    await visitor.getByRole('dialog').getByRole('button', { name: 'Mark fixed' }).click();
    await expect(visitor.getByText(/^The resident via WhatsApp, /)).toBeVisible();
    await visitor.getByLabel('What was done?').fill('New motor');
    await visitor.getByRole('dialog').getByRole('button', { name: 'Mark fixed' }).click();
    await expect.poll(state).toBe('fixed|1');
    await visitor.context().clearCookies();

    // The resident's opens their receipt without signing in.
    const paid = localSql(
      `begin; ${asOwner} select record_payment('${tenancy}', 12300, 'cash', null, today_ist()); commit;`,
    )
      .match(/[0-9a-f]{8}-[0-9a-f-]{27}/g)!
      .at(-1)!;
    expect(queued('payment_approved', paid)).toBe('1');
    await visitor.goto(`/w/${code('payment_approved', paid)}`);
    await expect(visitor.getByText(/R-\d{4}/).first()).toBeVisible();
    await noHorizontalScroll(visitor);
    // STOP: off at once, on their page too, and nothing more is sent.
    await waMessage(visitor, residentNumber, 'STOP');
    await expect
      .poll(() =>
        localSql(`select stopped_at is not null from wa_residents where tenant_id = '${tenant}'`),
      )
      .toBe('t');
    await visitor.goto(home);
    await expect(messages).not.toBeChecked();
    const later = localSql(
      `begin; ${asOwner} select record_payment('${tenancy}', 12300, 'cash', null, today_ist()); commit;`,
    )
      .match(/[0-9a-f]{8}-[0-9a-f-]{27}/g)!
      .at(-1)!;
    expect(queued('payment_approved', later)).toBe('0');
    await visitor.goto(`/w/${'A'.repeat(32)}`);
    await expect(
      visitor.getByRole('heading', { name: 'This link has stopped working' }),
    ).toBeVisible();
    await noHorizontalScroll(visitor);
  } finally {
    localSql(`delete from wa_residents where tenant_id = '${tenant}'`);
  }
  await openWhatsApp(warden, '/warden');
  await openWhatsApp(owner, '/owner');

  // The owner's own switch.
  await expect(alerts).toBeChecked();
  await alerts.click();
  await expect(alerts).not.toBeChecked();
  await noHorizontalScroll(owner);
  await alerts.click();
  await expect(alerts).toBeChecked();

  // The owner stops it for the warden, then disconnects their own phone.
  await stop.click();
  await expect(slot.getByRole('button', { name: 'Choose this warden' })).toBeVisible();
  // An old button does nothing for a warden who was removed.
  const oldTap = `wamid.e2e${digits(12)}`;
  await waMessage(warden, wardenNumber, `menu:rent_due@${KORAMANGALA}`, { id: oldTap, tap: true });
  await expect
    .poll(() =>
      localSql(`select work_status, outcome ->> 'result', body is null, matched_as is null
        from wa_messages where wa_message_id = '${oldTap}'`),
    )
    .toBe('done|unknown|t|t');
  await mine.getByRole('button', { name: 'Unlink my number' }).click();
  await expect(mine.getByText('Not connected')).toBeVisible();
  await openWhatsApp(warden, '/warden');
  await expect(wardenMine.getByText(/The owner hasn’t chosen you/)).toBeVisible();
  await startUnlinked(warden);
  await noHorizontalScroll(owner);
});

test('an owner with two PGs always sees the right one', async ({ browser }) => {
  test.setTimeout(90_000);
  const owner = await newPhone(browser, 'owner');
  const number = `9196${digits(8)}`;
  const PGS = [
    { id: KORAMANGALA, name: 'Sunrise Koramangala' },
    { id: HSR, name: 'Sunrise HSR' },
  ] as const;
  const type = (text: string) => askWa(owner, number, text);
  const tap = (id: string) => askWa(owner, number, id, true);
  const showOnWeb = async (name: string) => {
    await owner.goto('/owner');
    await owner.getByRole('button', { name: 'Menu' }).click();
    const pg = owner.getByRole('dialog').getByRole('button', { name: new RegExp(name) });
    if ((await pg.getAttribute('aria-current')) !== 'true') {
      await pg.click();
      await expect(owner.getByRole('dialog')).toHaveCount(0);
    }
    await owner.goto('/owner/rent');
    await expect(
      owner.getByRole('banner').getByRole('paragraph').filter({ hasText: name }),
    ).toBeVisible();
  };
  // Two residents called Rahul, put back at the end.
  const rahuls = localSql(`select string_agg(t.id || '=' || t.full_name, ';') from (
    select n.id, n.full_name from bed_status b join tenancies y on y.id = b.tenancy_id
    join tenants n on n.id = y.tenant_id where b.property_id = '${KORAMANGALA}' order by n.id limit 2) t`)
    .split(';')
    .map((x) => x.split('=') as [string, string]);
  expect(rahuls).toHaveLength(2);

  try {
    localSql(`insert into property_settings (property_id, org_id, whatsapp_assistant)
      select id, org_id, true from properties where id = '${HSR}'
      on conflict (property_id) do update set whatsapp_assistant = true`);
    rahuls.forEach(([id], i) =>
      localSql(
        `update tenants set full_name = 'Rahul ${['Verma', 'Mehta'][i]}' where id = '${id}'`,
      ),
    );
    await showOnWeb(PGS[0].name);
    await openWhatsApp(owner, '/owner');
    await startUnlinked(owner);

    // Nothing is answered until they choose.
    expect(await type(await connect(owner))).toMatch(/^Linked to DwellDesk\..*\nWhich PG\?$/);
    expect(await type('rent due')).toContain('Which PG?');

    for (const pg of [...PGS, PGS[0]]) {
      expect(await tap(`pg:${pg.id}`)).toBe(`You’re now on *${pg.name}*`);
      await showOnWeb(pg.name);
      const [today, rentDue] = [await type('today'), await tap(`menu:rent_due@${pg.id}`)];
      expect(today).toMatch(new RegExp(`^\\*${pg.name}\\* · Today`));
      expect(today).toContain(
        `Collected this month: ${await figure(owner, 'Collected this month')}`,
      );
      expect(rentDue).toMatch(new RegExp(`^\\*${pg.name}\\* · Rent due`));
      const due = await figure(owner, 'Still due');
      if (due === '₹0') expect(rentDue).toContain('No rent is due');
      else expect(rupees(rentDue)[0]).toBe(due);
      await owner.goto('/owner/beds');
      const filled = await figure(owner, 'Occupied');
      expect(today).toContain(`Beds: ${filled} of `);
    }

    // An old button answers for its own PG, and typing then follows it.
    expect(await tap(`menu:today@${HSR}`)).toMatch(/^\*Sunrise HSR\* · Today/);
    expect(await type('today')).toMatch(/^\*Sunrise HSR\* · Today/);
    expect(await type('change pg')).toBe('Now: *Sunrise HSR*\nWhich PG?');
    expect(await tap(`pg:${crypto.randomUUID()}`)).toContain('no longer works');

    // Two Rahuls: a choice, and each button shows that one.
    await tap(`pg:${KORAMANGALA}`);
    expect(await type('rahul')).toBe('*Sunrise Koramangala*\nWhich one?');
    for (const [tenant] of rahuls) {
      const [tenancy, room] = localSql(`select b.tenancy_id, r.name from bed_status b
        join rooms r on r.id = b.room_id join tenancies y on y.id = b.tenancy_id
        where y.tenant_id = '${tenant}'`).split('|');
      expect(await tap(`resident:${tenancy}@${KORAMANGALA}`)).toContain(`Rahul, room ${room},`);
    }
    // Nobody from the other PG.
    await tap(`pg:${HSR}`);
    expect(await type('rahul')).toContain('I didn’t get that');
  } finally {
    localSql(
      `update property_settings set whatsapp_assistant = false where property_id = '${HSR}'`,
    );
    for (const [id, name] of rahuls)
      localSql(`update tenants set full_name = '${name.replaceAll("'", "''")}' where id = '${id}'`);
    await showOnWeb(PGS[0].name);
    await openWhatsApp(owner, '/owner');
    await startUnlinked(owner);
  }
});
