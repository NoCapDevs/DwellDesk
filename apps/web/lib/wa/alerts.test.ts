import { describe, expect, it } from 'vitest';
import { matchButton, NOBODY, planReply } from '@dwelldesk/assistant';
import { alertMessage } from './alerts';
import { renderTemplate, TEMPLATES, type TemplateName } from './templates';
import { viewPath } from './view';

const ID = '01900000-0000-7000-8000-000000000001';
const PG = '01900000-0000-7000-8000-000000000002';
const names = Object.keys(TEMPLATES) as TemplateName[];
const who = { pg: 'Skyline PG', name: 'Karan Shah', room: '204' };
const bill = { ...who, kind: 'rent', month: '2026-12-01', date: '2026-12-05', total: 980_000 };
/** What the database sends for each (`wa_params`). */
const samples: Record<TemplateName, object> = {
  payment_to_check: bill,
  cash_wrong: bill,
  flag_reply: { ...bill, by: 'Suresh Patil', note: 'He gave me the remaining ₹500 in cash.' },
  payment_flagged: { ...bill, reason: 'short', note: null },
  cash_claimed: bill,
  bill_updated: { ...bill, total: 900_000 },
  cash_to_confirm: { ...bill, by: 'Suresh Patil', amount: 950_000 },
  cash_rest_due: { ...bill, by: 'Suresh Patil', amount: 400_000, rest: 550_000 },
  payment_approved: { ...bill, amount: 950_000 },
  cash_approved: { ...bill, amount: 400_000, left: 550_000 },
  proof_again: { ...bill, note: 'Pay the missing ₹500 and send that screenshot.' },
  new_tenant: {
    ...who,
    phone: '+919876543210',
    rent: 1_050_000,
    standard: 1_050_000,
    deposit: 2_100_000,
    date: '2027-01-01',
  },
  complaint_late: { ...who, note: 'geyser not working.' },
  complaint_new: { ...who, note: 'geyser not working' },
  rent_due: {
    ...{ pg: 'Skyline PG', name: 'Karan Shah', month: '2026-12-01', date: '2026-12-05' },
    ...{ amount: 980_000, paid: 0, fee: 30_000, total: 980_000 },
  },
  complaint_fixed: { ...who, note: 'geyser not working' },
};
const queued = (template: string, params: object) => ({
  ...{ template, params, about: ID, pg_id: PG, code: 'c0de' },
});
const read = (template: TemplateName, params: object = samples[template]) => {
  const m = alertMessage(queued(template, params));
  return m && renderTemplate(m.template, m.values);
};

describe('alertMessage', () => {
  it('reads as a plain sentence for every template', () => {
    expect(names.map((n) => [n, read(n)])).toMatchInlineSnapshot(`
      [
        [
          "payment_to_check",
          "A payment is ready to check at Skyline PG: Karan Shah, room 204, December rent ₹9,800. Open it to see what was sent.",
        ],
        [
          "cash_wrong",
          "Please check: Karan Shah, room 204 at Skyline PG says the cash amount recorded for December rent is wrong. Open it and flag it to your warden.",
        ],
        [
          "flag_reply",
          "Reply from Suresh about Karan Shah, room 204 at Skyline PG: He gave me the remaining ₹500 in cash. Open the payment to decide.",
        ],
        [
          "new_tenant",
          "New resident at Skyline PG: Karan Shah, room 204. Moving in 1 Jan. Rent ₹10,500, standard rent ₹10,500, deposit ₹21,000. Phone 98765 43210. View the details and ID before approving.",
        ],
        [
          "complaint_late",
          "A complaint from room 204 at Skyline PG has been open for more than 48 hours: geyser not working. Open it to see the details.",
        ],
        [
          "complaint_new",
          "New complaint from room 204 at Skyline PG: geyser not working. Update it when the work is done.",
        ],
        [
          "payment_flagged",
          "The owner flagged the payment of Karan Shah, room 204 at Skyline PG for December rent: Amount is less than the bill. Speak to them, then reply on the rent desk.",
        ],
        [
          "cash_claimed",
          "Please check: Karan Shah, room 204 at Skyline PG says they paid cash for December rent. Did you get this cash? Record it on the rent desk.",
        ],
        [
          "rent_due",
          "Hi Karan, your December rent at Skyline PG is ready. Rent ₹9,500 + late fee ₹300. Total ₹9,800. Due 5 Dec. Pay at the PG desk, then send your proof here.",
        ],
        [
          "bill_updated",
          "Hi Karan, your bill for December rent at Skyline PG was updated. New total ₹9,000. Open it to see the details.",
        ],
        [
          "cash_to_confirm",
          "Hi Karan, Suresh recorded ₹9,500 cash from you for December rent at Skyline PG. Is that right? Open the bill to confirm it.",
        ],
        [
          "cash_rest_due",
          "Hi Karan, Suresh recorded ₹4,000 cash for December rent at Skyline PG. Please pay the remaining ₹5,500 at the PG desk and send the screenshot.",
        ],
        [
          "payment_approved",
          "Hi Karan, your payment of ₹9,500 for December rent at Skyline PG is approved. Your receipt is ready.",
        ],
        [
          "cash_approved",
          "Hi Karan, your ₹4,000 cash for December rent at Skyline PG is approved. ₹5,500 is still due: pay it at the PG desk and send the screenshot.",
        ],
        [
          "proof_again",
          "Hi Karan, please send your payment for December rent at Skyline PG again. The owner says: Pay the missing ₹500 and send that screenshot. What you sent before is kept.",
        ],
        [
          "complaint_fixed",
          "Hi Karan, your complaint about geyser not working is marked as fixed. Is it working now?",
        ],
      ]
    `);
  });
  it('rent: no late fee, and part already paid', () => {
    const p = { ...samples.rent_due, fee: 0, total: 950_000, amount: 950_000 };
    expect(read('rent_due', p)).toContain('is ready. Rent ₹9,500. Due 5 Dec.');
    expect(read('rent_due', { ...p, paid: 400_000, amount: 550_000 })).toContain(
      'Rent ₹9,500. ₹5,500 is left to pay. Due 5 Dec.',
    );
  });
  it('a flag for another reason says what the owner wrote', () => {
    const p = { ...samples.payment_flagged, reason: 'other', note: 'Paid from whose account?' };
    expect(read('payment_flagged', p)).toContain(': Paid from whose account?. Speak');
  });
  it('says so when there is no standard rent or deposit', () => {
    const p = { ...samples.new_tenant, standard: null, deposit: null };
    expect(read('new_tenant', p)).toContain('standard rent not set, deposit none');
  });
  it('removes phone numbers, links and line breaks from what people wrote', () => {
    const said = (note: string) =>
      alertMessage(queued('complaint_new', { ...who, note }))?.values[2];
    expect(said('Tap leaks.\nCall 98765 43210 or +91-98765-43210 now')).toBe(
      'Tap leaks. Call or now',
    );
    expect(said('pay at https://evil.test/x?y or www.a.b or bit.ly/abc today')).toBe(
      'pay at or or today',
    );
    expect(said('No water.please send someone to 204, 3 days now')).toBe(
      'No water.please send someone to 204, 3 days now',
    );
    expect(said('९८७६५ ४३२१०')).toBe('no details');
    expect(said('x'.repeat(500))).toHaveLength(100);
  });
  it('is null for missing values, a missing code or an unknown template', () => {
    expect(alertMessage(queued('payment_approved', { ...who }))).toBeNull();
    expect(alertMessage(queued('flag_reply', { ...samples.flag_reply, note: null }))).toBeNull();
    expect(alertMessage({ ...queued('rent_due', samples.rent_due), code: null })).toBeNull();
    expect(alertMessage(queued('hello_world', who))).toBeNull();
    expect(alertMessage(queued('toString', who))).toBeNull();
  });
});

describe('every button works', () => {
  const WARDEN: TemplateName[] = ['payment_flagged', 'cash_claimed', 'complaint_new'];
  const RESIDENT: TemplateName[] = [
    ...(['rent_due', 'bill_updated', 'cash_to_confirm', 'cash_rest_due'] as const),
    ...(['payment_approved', 'cash_approved', 'proof_again', 'complaint_fixed'] as const),
  ];
  it.each(names)('%s', (name) => {
    const { buttons } = alertMessage(queued(name, samples[name]))!;
    expect(buttons).toHaveLength(TEMPLATES[name].buttons.length);
    TEMPLATES[name].buttons.forEach((b, i) => {
      if (b.kind === 'view') {
        expect(buttons[i]).toBe('c0de');
        const path = viewPath({
          ...{ template: name, about: ID },
          ...(RESIDENT.includes(name)
            ? { state: 'resident', token: 'T' }
            : { state: 'staff', role: WARDEN.includes(name) ? 'warden' : 'owner' }),
        });
        expect(path, 'somewhere of its own').not.toMatch(/^\/(owner|warden|t\/T)$/);
      } else if (name === 'complaint_fixed') {
        // Read by the database itself.
        expect(buttons[i]).toMatch(/^(works|notfixed):[0-9a-f-]{36}@[0-9a-f-]{36}$/);
      } else {
        const c = { pg: 'A', pgId: PG, role: 'owner' as const, pgs: 1 };
        const plan = planReply(matchButton(buttons[i]!, 'owner', NOBODY), c);
        const does = {
          Approve: { kind: 'decide', decision: 'approve' },
          ...{ Flag: { kind: 'decide', decision: 'flag' }, 'Mark fixed': { kind: 'mark' } },
        }[b.text as string];
        expect(does).toBeDefined();
        expect(plan).toMatchObject(does!);
        expect(JSON.stringify(plan)).toContain(ID);
      }
    });
  });
});

describe('TEMPLATES', () => {
  it('are the sixteen in the plan', () => expect(names).toHaveLength(16));
  it.each(names)('%s meets Meta’s rules', (name) => {
    const { body, example, buttons } = TEMPLATES[name];
    const used = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    expect(used).toEqual(example.map((_, i) => i + 1));
    expect(body).not.toMatch(/^\{\{|\}\}$/);
    for (const b of buttons) expect(b.text.length).toBeLessThanOrEqual(25);
    const kinds = buttons.map((b) => b.kind as string);
    expect(kinds.slice(0, -1)).not.toContain('view');
    // The longest names, rooms, reasons and notes people can enter.
    const long = Object.fromEntries(
      Object.entries(samples[name]).map(([k, v]) => [
        k,
        ['pg', 'name', 'room', 'by', 'note'].includes(k) ? 'x'.repeat(500) : v,
      ]),
    );
    expect(read(name, long)!.length).toBeLessThanOrEqual(1024);
  });
});
