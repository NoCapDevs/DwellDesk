import { localDate, type Paise } from '@dwelldesk/core';
import { describe, expect, it } from 'vitest';
import { changeRent, type ChangeBill, type ChangeInput } from './change-rent';

const day = localDate;
const rs = (n: number) => (n * 100) as Paise;
const bill = (
  id: string,
  from: string,
  to: string,
  more: Partial<ChangeBill> = {},
): ChangeBill => ({
  ...{ id, from: day(from), to: day(to), left: rs(9500), total: rs(9500) },
  lines: [{ kind: 'rent', amount: rs(9500), cancelled: false }],
  ...more,
});
const nov = bill('nov', '2026-11-01', '2026-11-30', { left: rs(0) });
const dec = bill('dec', '2026-12-01', '2026-12-31', {
  ...{ left: rs(9800), total: rs(9800) },
  lines: [
    { kind: 'rent', amount: rs(9500), cancelled: false },
    { kind: 'late_fee', amount: rs(300), cancelled: false },
  ],
});
const jan = bill('jan', '2027-01-01', '2027-01-31');
const ask = (over: Partial<ChangeInput>) =>
  changeRent({
    stay: {
      ...{ joinDate: day('2026-10-01'), billFrom: null, moveOut: null },
      beds: [{ id: 'a', bedId: 'b', from: day('2026-10-01'), to: null }],
    },
    ...{ bills: [jan, dec, nov], billId: 'dec', rent: null, onwards: false, removeLateFee: false },
    ...over,
  });
const changed = (over: Partial<ChangeInput>) =>
  ask(over).bills.map((b) => [b.invoice_id, b.lines.reduce((s, l) => s + l.amount, 0)]);

describe('changeRent', () => {
  it('only the late fee', () =>
    expect(ask({ removeLateFee: true })).toEqual({ bills: [], from: null, newTotal: rs(9500) }));
  it('only this month', () => {
    const r = ask({ rent: rs(9000) });
    expect([r.newTotal, r.from]).toEqual([rs(9300), null]);
    expect(changed({ rent: rs(9000) })).toEqual([['dec', rs(9000)]]);
  });
  it('this month onwards: later unpaid bills too, never a paid or earlier one', () => {
    expect(changed({ rent: rs(9000), onwards: true })).toEqual([
      ['dec', rs(9000)],
      ['jan', rs(9000)],
    ]);
    expect(ask({ rent: rs(9000), onwards: true, removeLateFee: true })).toMatchObject({
      ...{ from: '2026-12-01', newTotal: rs(9000) },
    });
  });
  it('nothing unpaid: from the day after the last bill', () => {
    const r = ask({ bills: [nov], billId: null, rent: rs(9000), onwards: true });
    expect(r).toEqual({ bills: [], from: '2026-12-01', newTotal: null });
  });
  it('a month they joined part-way is by days', () => {
    const joined = {
      ...{ joinDate: day('2026-12-16'), billFrom: null, moveOut: null },
      beds: [{ id: 'a', bedId: 'b', from: day('2026-12-16'), to: null }],
    };
    // 16 of 31 days.
    expect(changed({ stay: joined, bills: [dec], rent: rs(9300) })).toEqual([['dec', rs(4800)]]);
  });
  it('a cancelled late fee isn’t taken off twice', () => {
    const gone = {
      ...dec,
      total: rs(9500),
      lines: dec.lines.map((l) => ({ ...l, cancelled: l.kind === 'late_fee' })),
    };
    expect(ask({ bills: [gone], removeLateFee: true }).newTotal).toBe(rs(9500));
  });
});
