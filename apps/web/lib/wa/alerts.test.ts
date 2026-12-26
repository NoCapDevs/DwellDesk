import { describe, expect, it } from 'vitest';
import { matchButton, NOBODY, planReply } from '@dwelldesk/assistant';
import { alertMessage } from './alerts';
import { renderTemplate, TEMPLATES, type TemplateName } from './templates';
import { viewPath } from './view';

const ID = '01900000-0000-7000-8000-000000000001';
const PG = '01900000-0000-7000-8000-000000000002';
const names = Object.keys(TEMPLATES) as TemplateName[];
const who = { pg: 'Skyline PG', name: 'Karan Shah', room: '204' };
/** What the database sends for each (`wa_params`). */
const samples: Record<TemplateName, object> = {
  cash_approval: { ...who, amount: 600_000, method: 'cash', by: 'Suresh Patil' },
  proof_approval: { ...who, amount: 950_000, upi_ref: '412345678901', by: null },
  new_tenant: {
    ...who,
    rent: 1_050_000,
    standard: 1_050_000,
    deposit: 2_100_000,
    date: '2027-01-01',
  },
  complaint_late: { ...who, note: 'geyser not working.' },
  complaint_new: { ...who, note: 'geyser not working' },
  cash_sent_back: { ...who, amount: 600_000, reason: 'Amount is wrong' },
  rent_due: { ...who, amount: 950_000, month: '2026-12-01', date: '2027-01-05' },
  payment_approved: { ...who, amount: 950_000 },
  payment_sent_back: { ...who, amount: 950_000, reason: 'Amount is wrong' },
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
    expect(names.map((n) => read(n))).toEqual([
      'Payment to check at Skyline PG: Suresh recorded ₹6,000 cash from Karan Shah, room 204. Approve only after you receive the money.',
      'Payment to check at Skyline PG: Karan Shah, room 204 says they paid ₹9,500 by UPI, reference 412345678901. Check your bank or UPI app before approving.',
      'New resident at Skyline PG: Karan Shah, room 204. Rent ₹10,500, standard rent ₹10,500, deposit ₹21,000, moving in 1 Jan. View the details before approving.',
      'A complaint from room 204 at Skyline PG has been open for more than 48 hours: geyser not working. Open it to see the details.',
      'New complaint from room 204 at Skyline PG: geyser not working. Update it when the work is done.',
      'The owner sent back your entry of ₹6,000 from Karan Shah, room 204 at Skyline PG. Reason: Amount is wrong. Open the entry to correct it.',
      'Hi Karan, your December rent for Skyline PG is ₹9,500, due by 5 Jan. Open the bill to pay and send proof.',
      'Hi Karan, your payment of ₹9,500 at Skyline PG is approved. Your receipt is ready.',
      'Hi Karan, your payment of ₹9,500 at Skyline PG was sent back. Reason: Amount is wrong. Open the bill to send it again.',
      'Hi Karan, your complaint about geyser not working is marked as fixed. Is it working now?',
    ]);
  });
  it('a handover says how many residents, and is sent back on the web', () => {
    const p = {
      pg: 'A',
      by: 'Suresh',
      amount: 2_700_000,
      count: 3,
      handover: true,
      method: 'cash',
    };
    expect(read('cash_approval', p)).toContain('₹27,000 cash from 3 residents.');
    expect(alertMessage(queued('cash_approval', p))?.buttons).toEqual([
      `approve:handover:${ID}@${PG}`,
      `back:handover:${ID}@${PG}`,
    ]);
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
    expect(
      alertMessage(queued('proof_approval', { ...samples.proof_approval, upi_ref: null })),
    ).toBeNull();
    expect(alertMessage({ ...queued('rent_due', samples.rent_due), code: null })).toBeNull();
    expect(alertMessage(queued('hello_world', who))).toBeNull();
    expect(alertMessage(queued('toString', who))).toBeNull();
  });
});

describe('every button works', () => {
  const RESIDENT: TemplateName[] = [
    ...(['rent_due', 'payment_approved', 'payment_sent_back', 'complaint_fixed'] as const),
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
            : { state: 'staff', role: name === 'cash_sent_back' ? 'warden' : 'owner' }),
        });
        expect(path, 'somewhere of its own').not.toMatch(/^\/(owner|warden|t\/T)$/);
      } else if (name === 'complaint_fixed') {
        // Read by the database itself.
        expect(buttons[i]).toMatch(/^(works|notfixed):[0-9a-f-]{36}@[0-9a-f-]{36}$/);
      } else {
        const c = { pg: 'A', pgId: PG, role: 'owner' as const, pgs: 1 };
        const plan = planReply(matchButton(buttons[i]!, 'owner', NOBODY), c);
        const does = {
          ...{ Approve: { kind: 'decide', decision: 'approve' }, 'Send back': { kind: 'why' } },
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
  it('are the ten in the plan', () => expect(names).toHaveLength(10));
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
        ['pg', 'name', 'room', 'by', 'note', 'reason', 'upi_ref'].includes(k) ? 'x'.repeat(500) : v,
      ]),
    );
    expect(read(name, long)!.length).toBeLessThanOrEqual(1024);
  });
});
