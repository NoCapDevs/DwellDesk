import { localDate, paise } from '@dwelldesk/core';
import { describe, expect, it } from 'vitest';
import { planReply } from './answers';
import { decidedReply, itemReply, waitingReply, type Item, type Waiting } from './approvals';
import { matchButton, NOBODY } from './match';
import { LIMITS, type MenuContext, type Reply } from './menu';

const PG = '44444444-4444-7444-8444-444444444441';
const ID = '01900000-0000-7000-8000-000000000001';
const c: MenuContext = { pg: 'Skyline PG', pgId: PG, role: 'owner', pgs: 1 };
const site = 'https://x.test';
const day = localDate('2026-12-26');
const base = { id: ID, state: 'waiting' as const };
const joiner: Item = {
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
  ...{ status: 'ok', count: rows.length, more: false, payments: 0, notices: 0, rows, ...over },
});

describe('what is waiting', () => {
  it('one line each; payments and notices are on the web', () => {
    const r = waitingReply(list([joiner, joiner], { payments: 3, notices: 1 }), 1, c, site);
    expect(r.text).toBe(
      '*Skyline PG* · Approvals\n2 new residents waiting. Tap one to see it.\n3 payments to check and 1 notice to confirm on the web: https://x.test/owner',
    );
    expect(r.list!.rows[0]).toMatchObject({
      title: 'Aditi',
      description: 'New resident · room 301 · ₹8,500 a month',
    });
    expect(means(r)[0]).toEqual({ kind: 'see', what: 'resident', id: ID });
  });
  it('only payments wait', () => {
    const r = waitingReply(list([], { payments: 1 }), 1, c, site);
    expect(r.text).toContain('No new residents are waiting.\n1 payment to check on the web');
  });
  it('nine and "More" is WhatsApp’s ten', () => {
    const r = waitingReply(
      list(Array<Item>(9).fill(joiner), { count: 30, more: true }),
      2,
      c,
      site,
    );
    expect(r.list!.rows).toHaveLength(LIMITS.rows);
    expect(means(r)[9]).toEqual({ kind: 'approvals', page: 3 });
  });
  it('nothing, or an old "More"', () => {
    expect(waitingReply(list([]), 1, c, site).text).toContain('Nothing is waiting');
    expect(waitingReply(list([], { count: 4 }), 2, c, site).text).toContain('Nothing more');
  });
});

describe('one item', () => {
  it('a new resident: the terms, a link for the ID, never the ID', () => {
    const r = see(joiner);
    expect(r.text).toContain('Rent: ₹8,500 a month\nYour standard rent: ₹9,000\nDeposit: ₹18,000');
    expect(r.text).toContain('https://x.test/owner/approvals/t1');
    expect(titles(r)).toEqual(['Approve', 'Flag']);
    expect(means(r)).toEqual([
      { kind: 'decide', what: 'resident', id: ID, decision: 'approve' },
      { kind: 'decide', what: 'resident', id: ID, decision: 'flag' },
    ]);
    expect(see({ ...joiner, standard: joiner.rent }).text).toContain('This is your standard rent');
    expect(see({ ...joiner, standard: null }).text).toContain('No standard rent is set');
  });
  it('flagged: can still be approved', () => {
    const r = see({ ...joiner, state: 'flagged', handled });
    expect(titles(r)).toEqual(['Approve']);
    expect(r.text).toMatch(/Flagged by Meera on the web, 26 Dec, 10:42\sam$/u);
  });
  it('already handled: who, where and when, and no buttons', () => {
    const r = see({ ...joiner, state: 'approved', handled });
    expect(r.text).toMatch(/Approved by Meera on the web, 26 Dec, 10:42\sam$/u);
    expect(r.buttons).toBeUndefined();
  });
});

describe('deciding', () => {
  const did = (over: object) =>
    decidedReply({ status: 'done', decision: 'approve', item: joiner, ...over }, c).text;
  it('says what was done', () => {
    expect(did({})).toContain('Approved: Aditi Rao, room 301, ₹8,500 a month.');
    expect(did({ decision: 'flag', item: joiner })).toContain(
      'Bills use your standard rent, ₹9,000. Speak to Suresh about it.',
    );
    expect(did({ decision: 'flag', item: { ...joiner, standard: joiner.rent } })).not.toContain(
      'Bills',
    );
  });
  it('or that nothing changed', () => {
    const item: Item = {
      ...joiner,
      state: 'flagged',
      handled: { ...handled, me: true, channel: 'whatsapp' },
    };
    expect(decidedReply({ status: 'handled', item }, c).text).toMatch(
      /Flagged by you on WhatsApp, 26 Dec, 10:42\sam\. Nothing changed\.$/u,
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
      `see:resident:${ID}`,
      `approve:resident:${ID}`,
      `flag:resident:${ID}`,
    ])
      expect(planReply(matchButton(`${id}@${PG}`, 'warden', NOBODY), w), id).toMatchObject({
        reply: { text: '*Skyline PG*\nOnly the owner can do this.' },
      });
    expect(waitingReply({ status: 'not_owner' }, 1, w, site).text).toContain('Only the owner');
  });
  it('made-up buttons mean nothing', () => {
    for (const id of ['approve:payment', 'see:handover', 'back:resident', 'approve:complaint'])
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
    expect(decidedReply({ status: 'done', decision: 'flag', item: bare }, c).text)
      // Nobody to speak to, and no standard rent to bill.
      .toMatch(/They are not approved\. You can approve them later on the web\.$/u);
    expect(waitingReply(list([{ ...bare, name: ' ' }]), 1, c, site).list!.rows[0]!.title).toBe(
      'New resident',
    );
  });
  it('two notices', () => {
    expect(waitingReply(list([], { notices: 2 }), 1, c, site).text).toContain('2 notices to');
  });
  it('dealt with, but nobody recorded who', () => {
    expect(see({ ...joiner, state: 'approved' }).text).toMatch(/\nApproved$/u);
  });
  it('someone who is no longer the owner, or an item that is gone', () => {
    expect(itemReply({ status: 'not_owner' }, c, site).text).toContain('Only the owner');
    expect(itemReply({ status: 'stale' }, c, site).text).toContain('no longer works');
    expect(decidedReply({ status: 'not_owner' }, c).text).toContain('Only the owner');
  });
});
