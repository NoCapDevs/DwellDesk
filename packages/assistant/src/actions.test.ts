import { paise } from '@dwelldesk/core';
import { describe, expect, it } from 'vitest';
import { askReply, fixedReply, ranReply, tapReply, whoReply, type Ran } from './actions';
import { matchButton, matchText, NOBODY } from './match';
import { LIMITS, type MenuContext } from './menu';
import { planReply } from './answers';

const PG = '44444444-4444-7444-8444-444444444441';
const ID = '01900000-0000-7000-8000-000000000001';
const c: MenuContext = { pg: 'Skyline PG', pgId: PG, role: 'warden', pgs: 1 };
const asked = {
  ...({ status: 'asked', id: ID, action: 'record_cash', name: 'Rahul Verma' } as const),
  ...{ room: '204', amount: paise(600000), repeated: false },
};
const saved = {
  ...({ status: 'saved', action: 'record_cash', name: 'Rahul Verma' } as const),
  ...{ amount: paise(600000), waiting: true, at: '2026-12-26T05:12:00Z' },
};

describe('the question', () => {
  it('says what will be saved, with Confirm and Cancel', () => {
    expect(askReply(asked, c, 'https://x.test')).toEqual({
      text: '*Skyline PG*\nRecord ₹6,000 cash from Rahul, room 204?',
      buttons: [
        { id: `do:${ID}@${PG}`, title: 'Confirm' },
        { id: `no:${ID}@${PG}`, title: 'Cancel' },
      ],
    });
  });
  it('points out the same cash twice in a day', () => {
    expect(askReply({ ...asked, repeated: true }, c, '').text).toContain(
      '₹6,000 cash from Rahul was already recorded today',
    );
  });
  it('fits WhatsApp, and its buttons come back as what they are', () => {
    const { text, buttons } = askReply({ ...asked, name: 'अ'.repeat(120) }, c, '');
    expect(text.length).toBeLessThanOrEqual(LIMITS.text);
    expect(buttons!.map((b) => matchButton(b.id, 'warden', NOBODY))).toEqual([
      { kind: 'confirm', id: ID, yes: true },
      { kind: 'confirm', id: ID, yes: false },
    ]);
    for (const b of buttons!) {
      expect(b.id.length).toBeLessThanOrEqual(LIMITS.id);
      expect(b.title.length).toBeLessThanOrEqual(LIMITS.buttonTitle);
    }
  });
  it('too much, or no longer there: the web, and nothing to confirm', () => {
    const much = askReply({ status: 'too_much', max: paise(10_000_000) }, c, 'https://x.test');
    expect(much.text).toContain('more than ₹1,00,000 on the web: https://x.test/warden/cash');
    expect(much.buttons).toBeUndefined();
    expect(askReply({ status: 'gone' }, c, '').text).toContain('Nothing was saved');
  });
});

describe('after a tap', () => {
  it.each<[Ran, string]>([
    [saved, 'Saved: ₹6,000 cash from Rahul. It now waits for the owner’s approval.'],
    [{ ...saved, waiting: false }, 'Saved: ₹6,000 cash from Rahul.'],
    [{ status: 'cancelled' }, 'Cancelled. Nothing was saved.'],
    [{ status: 'was_cancelled' }, 'This was cancelled. Nothing was saved.'],
    [{ status: 'expired' }, 'This button has expired. Nothing was saved. Type it again.'],
    [{ status: 'stale' }, 'This button no longer works. Nothing was saved.'],
    [{ status: 'refused', reason: 'Tenant not found' }, 'Tenant not found. Nothing was saved.'],
  ])('%j', (r, text) => {
    expect(ranReply(r, c)).toMatchObject({
      text: `*Skyline PG*\n${text}`,
      list: { button: 'Menu' },
    });
  });
  it('a second tap gives the time in India', () => {
    expect(ranReply({ ...saved, status: 'already_saved' }, c).text).toMatch(
      /Already saved at 10:42\sam: ₹6,000 cash from Rahul\. Nothing changed\.$/u,
    );
  });
});

describe('typing instead of tapping', () => {
  it.each(['yes', 'Haan', 'ok!', 'haan ji', 'हाँ'])('%s is not a Confirm', (word) => {
    expect(matchText(word, 'warden', NOBODY)).toEqual({ kind: 'yes' });
  });
  it('says to tap', () => expect(tapReply(c).text).toContain('Tap Confirm to save it'));
});

describe('what is asked', () => {
  const pg = {
    people: [{ id: 'a', name: 'Rahul Verma', room: '204' }],
    rooms: ['204'],
    warden: null,
  };
  const plan = (text: string) => planReply(matchText(text, 'warden', pg), c);
  it('a clear entry is asked about, never saved', () => {
    for (const text of ['cash 6000 rahul', '6k cash 204'])
      expect(plan(text)).toEqual({
        kind: 'ask',
        action: 'record_cash',
        details: { tenancy_id: 'a', amount: 600000 },
      });
  });
  it('something missing: how to type it', () => {
    for (const text of ['cash rahul', 'cash 6000 room', 'cash 6000'])
      expect(plan(text), text).toMatchObject({
        kind: 'reply',
        reply: { text: expect.stringContaining('_cash 6000 rahul_') as string },
      });
  });
  it('a name one letter off, or two people: choose first, with the amount kept', () => {
    expect(plan('cash 6000 rahal')).toMatchObject({ kind: 'who', amount: 600000 });
    const two = [...pg.people, { id: 'b', name: 'Rahul Mehta', room: '204' }];
    const all = matchText('cash 6000 rahul', 'warden', { ...pg, people: two });
    const p = planReply(all, c);
    if (p.kind !== 'who') throw new Error(p.kind);
    const r = whoReply(p.options, p.amount, ID, c);
    expect(r.text).toBe('*Skyline PG*\n₹6,000 cash. Which one?');
    expect(r.buttons?.map((b) => b.title)).toEqual(['Rahul V · 204', 'Rahul M · 204']);
    expect(r.buttons?.[0]?.id).toBe(`pick:${ID}:a@${PG}`);
    expect(JSON.stringify(r.buttons)).not.toContain('6000');
  });
  it('after choosing, the question has the full name', () => {
    expect(askReply(asked, c, '', true).text).toContain('cash from Rahul Verma, room 204?');
    expect(planReply(matchButton(`pick:${ID}:${PG}@${PG}`, 'warden', NOBODY), c)).toEqual({
      kind: 'ask',
      action: 'record_cash',
      details: { tenancy_id: PG, draft: ID },
    });
  });
});

describe('complaint fixed', () => {
  const about = { action: 'complaint_fixed', note: 'Geyser not working', room: '204' } as const;
  const row = (n: number) => ({ id: ID.slice(0, -1) + n, note: 'x'.repeat(500), room: '204' });
  it('asks about the complaint in its own words', () => {
    expect(askReply({ status: 'asked', id: ID, ...about }, c, '').text).toBe(
      '*Skyline PG*\nMark “Geyser not working”, room 204, as fixed?',
    );
    const long = askReply({ status: 'asked', id: ID, ...about, note: 'क '.repeat(250) }, c, '');
    expect(long.text.length).toBeLessThan(200);
    expect(ranReply({ status: 'saved', ...about, at: '' }, c).text).toContain(
      'Marked fixed: “Geyser not working”, room 204.',
    );
    expect(askReply({ status: 'already_fixed' }, c, '').text).toContain('already marked fixed');
  });
  it('none, or several to choose from', () => {
    expect(fixedReply({ count: 0, rows: [] }, '204', c).text).toContain(
      'No open complaints for room 204.',
    );
    const r = fixedReply(
      { count: 12, rows: Array.from({ length: 10 }, (_, i) => row(i)) },
      null,
      c,
    );
    expect(r.list!.rows).toHaveLength(LIMITS.rows);
    expect(r.text).toContain('The oldest are shown');
    for (const x of r.list!.rows) {
      expect(x.description!.length).toBeLessThanOrEqual(LIMITS.rowDescription);
      expect(matchButton(x.id, 'warden', NOBODY).kind).toBe('fixed');
    }
  });
  it('typed for a room, or from the menu', () => {
    expect(plan2('204 fixed')).toEqual({ kind: 'fixed', room: '204' });
    expect(planReply(matchButton(`menu:complaint_fixed@${PG}`, 'warden', NOBODY), c)).toEqual({
      kind: 'fixed',
      room: null,
    });
  });
  const plan2 = (t: string) =>
    planReply(matchText(t, 'warden', { people: [], rooms: ['204'], warden: null }), c);
});

describe('the less usual replies', () => {
  const about = { action: 'complaint_fixed', note: 'No water', room: null } as const;
  it('the owner is sent to their own page, and an old question says so', () => {
    const owner = { ...c, role: 'owner' as const };
    expect(
      askReply({ status: 'too_much', max: paise(10_000_000) }, owner, 'https://x.test').text,
    ).toContain('https://x.test/owner/rent');
    for (const a of [{ status: 'expired' }, { status: 'draft', id: ID }] as const)
      expect(askReply(a, c, '').text).toContain('expired. Nothing was saved. Type it again.');
  });
  it('a complaint from someone who moved out has no room', () => {
    expect(askReply({ status: 'asked', id: ID, ...about }, c, '').text).toContain(
      'Mark “No water”, as fixed?',
    );
    expect(ranReply({ status: 'already_saved', ...about, at: saved.at }, c).text).toMatch(
      /Already saved at 10:42\sam: “No water” is fixed\. Nothing changed\.$/u,
    );
    const r = fixedReply({ count: 1, rows: [{ id: ID, note: 'No water', room: null }] }, null, c);
    expect(r.list!.rows[0]!.title).toBe('Moved out');
    expect(r.text).not.toContain('The oldest are shown');
    expect(fixedReply({ count: 0, rows: [] }, null, c).text).toContain('No open complaints.');
  });
  it('an old button for a resident who left, or a complaint', () => {
    expect(planReply(matchButton(`fixed:${ID}@${PG}`, 'warden', NOBODY), c)).toEqual({
      kind: 'ask',
      action: 'complaint_fixed',
      details: { complaint_id: ID },
    });
    expect(planReply(matchButton(`mark:${ID}@${PG}`, 'warden', NOBODY), c)).toEqual({
      kind: 'mark',
      complaintId: ID,
    });
    expect(planReply(matchButton(`do:${ID}@${PG}`, 'warden', NOBODY), c)).toEqual({
      kind: 'run',
      id: ID,
      yes: true,
    });
    expect(planReply({ kind: 'yes' }, c)).toMatchObject({ kind: 'yes' });
    expect(planReply({ kind: 'gone' }, c)).toMatchObject({
      reply: { text: expect.stringContaining('Not found') as string },
    });
    expect(planReply({ kind: 'ask_who' }, c)).toMatchObject({
      reply: { text: expect.stringContaining('Type a name or room') as string },
    });
    expect(planReply({ kind: 'changed' }, c)).toMatchObject({
      reply: { text: 'You’re now on *Skyline PG*' },
    });
  });
});
