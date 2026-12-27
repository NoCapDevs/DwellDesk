import { describe, expect, it } from 'vitest';
import { verdict, type SentPayment } from './rent-words';

const sent: SentPayment = {
  ...{ cash: 0, cashBy: 'Suresh', cashConfirmed: false, claimed: false, disputed: false },
  ...{ screenshots: 0, rest: 950_000, asked: false },
};
const says = (over: Partial<SentPayment>, hasWarden = true) =>
  verdict({ ...sent, ...over }, 'Karan Shah', hasWarden, 'Suresh').text;

describe('what the owner is told to check', () => {
  it.each<[string, Partial<SentPayment>]>([
    ['The screenshot should show ₹9,500', { screenshots: 1 }],
    ['The screenshots together should show ₹9,500', { screenshots: 2 }],
    [
      'Rest paid with cash, please verify. The screenshot should show ₹5,500',
      { screenshots: 1, cash: 400_000, rest: 550_000 },
    ],
    [
      '₹4,000 cash received. Waiting for Karan to pay the remaining ₹5,500',
      { cash: 400_000, rest: 550_000 },
    ],
    [
      'Suresh and Karan both say it was paid in cash',
      { cash: 950_000, rest: 0, cashConfirmed: true },
    ],
    ['Karan hasn’t confirmed this cash yet', { cash: 950_000, rest: 0 }],
    ['Karan says they paid cash. Suresh hasn’t recorded it yet', { claimed: true }],
    ['Karan says the ₹4,000 cash entry is wrong', { cash: 400_000, disputed: true }],
    ['Waiting for Karan to send another screenshot', { screenshots: 1, asked: true }],
  ])('%s', (text, over) => expect(says(over)).toBe(text));
  it('no warden: the owner has the cash or doesn’t', () =>
    expect(says({ claimed: true }, false)).toBe(
      'Karan says they paid cash. Approve only if you have it',
    ));
});
