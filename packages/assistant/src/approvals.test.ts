import { localDate, paise } from '@dwelldesk/core';
import { describe, expect, it } from 'vitest';
import { planReply } from './answers';
import {
  decidedReply,
  itemReply,
  waitingReply,
  whyReply,
  type Item,
  type Waiting,
} from './approvals';
import { matchButton, NOBODY } from './match';
import { LIMITS, type MenuContext, type Reply } from './menu';

const PG = '44444444-4444-7444-8444-444444444441';
const ID = '01900000-0000-7000-8000-000000000001';
const c: MenuContext = { pg: 'Skyline PG', pgId: PG, role: 'owner', pgs: 1 };
const site = 'https://x.test';
const day = localDate('2026-12-26');
const base = { id: ID, state: 'waiting' as const };
const cash: Item & { what: 'payment' } = {
  ...{ ...base, what: 'payment', name: 'Rahul Verma', room: '204', amount: paise(600000) },
  ...{ method: 'cash', upi_ref: null, paid_on: day, by: 'Suresh Patil' },
};
const upi: Item = { ...cash, method: 'upi', upi_ref: '412345678901', by: null };
const handover: Item & { what: 'handover' } = {
  ...{ ...base, what: 'handover', by: 'Suresh Patil', handed_on: day, count: 12 },
  amount: paise(7_200_000),
  rows: Array.from({ length: 10 }, () => ({ name: 'अ'.repeat(120), amount: paise(600000) })),
};
const joiner: Item & { what: 'resident' } = {
  ...{ ...base, what: 'resident', name: 'Aditi Rao', room: '301', tenancy_id: 't1' },
  ...{ rent: paise(850000), standard: paise(900000), deposit: paise(1800000), joining_on: day },
  by: 'Suresh Patil',
};
const handled = {
  ...{ by: 'Meera Shah', me: false, at: '2026-12-26T05:12:00Z', channel: 'web' as const },
};
const see = (item: Item) => itemReply({ status: 'ok', item }, c, site);
const titles = (r: Reply) => (r.buttons ?? r.list?.rows ?? []).map((b) => b.title);
const means = (r: Reply) =>
  (r.buttons ?? r.list?.rows ?? []).map((b) => matchButton(b.id, 'owner', NOBODY));
const list = (rows: Item[], over: object = {}): Waiting => ({
  ...{ status: 'ok', count: rows.length, more: false, notices: 0, rows, ...over },
});

describe('what is waiting', () => {
  it('one line each, the amount first', () => {
    const r = waitingReply(list([cash, upi, handover, joiner], { notices: 1 }), 1, c, site);
    expect(r.text).toBe(
      '*Skyline PG* · Approvals\n4 waiting. Tap one to see it.\n1 notice to confirm on the web: https://x.test/owner',
    );
    expect(r.list!.rows.map((x) => [x.title, x.description])).toEqual([
      ['₹6,000 · Rahul', 'Cash · room 204 · 26 Dec · from Suresh'],
      ['₹6,000 · Rahul', 'UPI · room 204 · 26 Dec'],
      ['₹72,000 · Suresh', 'Cash handed over · 12 entries · 26 Dec'],
      ['Aditi', 'New resident · room 301 · ₹8,500 a month'],
    ]);
    expect(means(r)[0]).toEqual({ kind: 'see', what: 'payment', id: ID });
  });
  it('nine and "More" is WhatsApp’s ten', () => {
    const r = waitingReply(list(Array<Item>(9).fill(cash), { count: 30, more: true }), 2, c, site);
    expect(r.list!.rows).toHaveLength(LIMITS.rows);
    expect(means(r)[9]).toEqual({ kind: 'approvals', page: 3 });
  });
  it('nothing, or an old "More"', () => {
    expect(waitingReply(list([]), 1, c, site).text).toContain('Nothing is waiting');
    expect(waitingReply(list([], { count: 4 }), 2, c, site).text).toContain('Nothing more');
  });
});

describe('one item', () => {
  it('a warden’s entry', () => {
    const r = see(cash);
    expect(r.text).toBe(
      '*Skyline PG*\n*₹6,000* from Rahul Verma, room 204\nCash, 26 Dec\nEntered by Suresh',
    );
    expect(titles(r)).toEqual(['Approve', 'Send back']);
    expect(means(r)).toEqual([
      { kind: 'decide', what: 'payment', id: ID, decision: 'approve', reason: null },
      { kind: 'why', what: 'payment', id: ID },
    ]);
  });
  it('a resident’s UPI payment has its reference', () => {
    expect(see(upi).text).toContain('UPI reference: 412345678901\nSent by the resident');
  });
  it('a handover fits with the longest names, and links to the web for part of it', () => {
    const r = see(handover);
    expect(r.text.length).toBeLessThanOrEqual(LIMITS.text);
    expect(r.text).toContain('and 2 more');
    expect(r.text).toContain('https://x.test/owner/rent#handovers');
    expect(titles(r)).toEqual(['Approve']);
  });
  it('a new resident: the terms, a link for the ID, never the ID', () => {
    const r = see(joiner);
    expect(r.text).toContain('Rent: ₹8,500 a month\nYour standard rent: ₹9,000\nDeposit: ₹18,000');
    expect(r.text).toContain('https://x.test/owner/approvals/t1');
    expect(titles(r)).toEqual(['Approve', 'Flag']);
    expect(see({ ...joiner, standard: joiner.rent }).text).toContain('This is your standard rent');
    expect(see({ ...joiner, standard: null }).text).toContain('No standard rent is set');
  });
  it('flagged: can still be approved', () => {
    const r = see({ ...joiner, state: 'flagged', handled });
    expect(titles(r)).toEqual(['Approve']);
    expect(r.text).toMatch(/Flagged by Meera on the web, 26 Dec, 10:42\sam$/u);
  });
  it('already handled: who, where and when, and no buttons', () => {
    const done: Item = { ...cash, state: 'approved', handled };
    for (const r of [see(done), whyReply({ status: 'ok', item: done }, c, site)]) {
      expect(r.text).toMatch(/Approved by Meera on the web, 26 Dec, 10:42\sam$/u);
      expect(r.buttons).toBeUndefined();
    }
  });
});

describe('deciding', () => {
  it('sending back asks why first; a reason does it', () => {
    const r = whyReply({ status: 'ok', item: cash }, c, site);
    expect(r.text).toContain('Send back ₹6,000 cash from Rahul Verma, room 204. Why?');
    expect(titles(r)).toEqual(['Money not received', 'Amount is wrong', 'Wrong tenant']);
    expect(means(r)[1]).toEqual({
      ...{ kind: 'decide', what: 'payment', id: ID, decision: 'back', reason: 'amount' },
    });
    for (const b of r.buttons!) {
      expect(b.title.length).toBeLessThanOrEqual(LIMITS.buttonTitle);
      expect(b.id.length).toBeLessThanOrEqual(LIMITS.id);
    }
  });
  const did = (over: object) =>
    decidedReply({ status: 'done', decision: 'approve', reason: null, item: cash, ...over }, c)
      .text;
  it('says what was done', () => {
    expect(did({})).toContain('Approved: ₹6,000 cash from Rahul Verma, room 204.');
    expect(did({ item: handover })).toContain('Approved: ₹72,000 cash handed over by Suresh');
    expect(did({ decision: 'back', reason: 'Wrong tenant' })).toContain('Reason: Wrong tenant');
    expect(did({ decision: 'flag', item: joiner })).toContain(
      'Bills use your standard rent, ₹9,000. Speak to Suresh about it.',
    );
    expect(did({ decision: 'flag', item: { ...joiner, standard: joiner.rent } })).not.toContain(
      'Bills',
    );
  });
  it('or that nothing changed', () => {
    const item: Item = {
      ...cash,
      state: 'sent_back',
      handled: { ...handled, me: true, channel: 'whatsapp' },
    };
    expect(decidedReply({ status: 'handled', item }, c).text).toMatch(
      /Sent back by you on WhatsApp, 26 Dec, 10:42\sam\. Nothing changed\.$/u,
    );
    expect(decidedReply({ status: 'refused', reason: 'No' }, c).text).toContain('No. Nothing');
    expect(decidedReply({ status: 'stale' }, c).text).toContain('no longer works');
  });
});

describe('a warden', () => {
  it('gets nothing, from any button', () => {
    const w = { ...c, role: 'warden' as const };
    for (const id of [
      'approvals:2',
      `see:payment:${ID}`,
      `approve:handover:${ID}`,
      `back:payment:${ID}`,
      `back-money:payment:${ID}`,
      `flag:resident:${ID}`,
    ])
      expect(planReply(matchButton(`${id}@${PG}`, 'warden', NOBODY), w), id).toMatchObject({
        reply: { text: '*Skyline PG*\nOnly the owner can do this.' },
      });
    expect(waitingReply({ status: 'not_owner' }, 1, w, site).text).toContain('Only the owner');
  });
  it('made-up buttons mean nothing', () => {
    for (const id of ['flag:payment', 'back:resident', 'back-other:payment', 'approve:complaint'])
      expect(matchButton(`${id}:${ID}@${PG}`, 'owner', NOBODY), id).toEqual({ kind: 'none' });
  });
});

describe('missing details are left out, not guessed', () => {
  it('no room, no deposit, no link', () => {
    const bare = { ...joiner, room: null, deposit: null, standard: null, by: null };
    const text = see(bare).text;
    expect(text).toContain('*Aditi Rao*\nRent');
    expect(text).toContain('Deposit: none');
    expect(text).not.toContain('Joining link');
    expect(decidedReply({ status: 'done', decision: 'flag', reason: null, item: bare }, c).text)
      // Nobody to speak to, and no standard rent to bill.
      .toMatch(/They are not approved\. You can approve them later on the web\.$/u);
    expect(waitingReply(list([{ ...bare, name: ' ' }]), 1, c, site).list!.rows[0]!.title).toBe(
      'New resident',
    );
  });
  it('one entry, and a UPI payment sent back', () => {
    const one = { ...handover, count: 1, rows: handover.rows.slice(0, 1) };
    expect(see(one).text).toContain('1 entry, handed over');
    expect(see(one).text).not.toContain('more');
    expect(whyReply({ status: 'ok', item: upi }, c, site).text).toContain('₹6,000 UPI from Rahul');
  });
  it('two notices', () => {
    expect(waitingReply(list([], { notices: 2 }), 1, c, site).text).toContain('2 notices to');
  });
  it('dealt with, but nobody recorded who', () => {
    expect(see({ ...cash, state: 'approved' }).text).toMatch(/\nApproved$/u);
  });
  it('someone who is no longer the owner, or an item that is gone', () => {
    expect(itemReply({ status: 'not_owner' }, c, site).text).toContain('Only the owner');
    expect(whyReply({ status: 'stale' }, c, site).text).toContain('no longer works');
    expect(decidedReply({ status: 'not_owner' }, c).text).toContain('Only the owner');
  });
  it('a handover is sent back on the web', () => {
    expect(matchButton(`back:handover:${ID}@${PG}`, 'owner', NOBODY)).toEqual({
      ...{ kind: 'why', what: 'handover', id: ID },
    });
    expect(whyReply({ status: 'ok', item: handover }, c, site).text).toContain('use the web');
  });
});
