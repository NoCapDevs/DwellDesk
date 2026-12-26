import { paise } from '@dwelldesk/core';
import { describe, expect, it } from 'vitest';
import { askReply, ranReply, tapReply, type Ran } from './actions';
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
  const plan = (text: string) => planReply(matchText(text, 'warden', pg), c, '');
  it('a clear entry is asked about, never saved', () => {
    for (const text of ['cash 6000 rahul', '6k cash 204'])
      expect(plan(text)).toEqual({
        kind: 'ask',
        action: 'record_cash',
        tenancyId: 'a',
        amount: 600000,
      });
  });
  it('something missing, or a name one letter off, is not asked yet', () => {
    for (const text of ['cash rahul', 'cash 6000 room', 'cash 6000 rahal'])
      expect(plan(text).kind, text).toBe('reply');
  });
});
