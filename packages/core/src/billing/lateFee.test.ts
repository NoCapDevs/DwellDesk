import { describe, expect, it } from 'vitest';
import { localDate as d } from '../dates';
import { MoneyError, paise, rupees, ZERO } from '../money';
import { lateFeeFor, validateLateFeeRule } from './lateFee';

const due = d('2027-02-05');

describe('lateFeeFor', () => {
  it('is zero for none, paid, or within grace', () => {
    expect(lateFeeFor({ kind: 'none' }, due, d('2027-03-01'), rupees(100))).toBe(0);
    const flat = { kind: 'flat', amount: rupees(200), graceDays: 3 } as const;
    expect(lateFeeFor(flat, due, d('2027-03-01'), ZERO)).toBe(0);
    expect(lateFeeFor(flat, due, d('2027-02-08'), rupees(100))).toBe(0);
  });

  it('charges a flat fee once grace has passed', () => {
    const flat = { kind: 'flat', amount: rupees(200), graceDays: 3 } as const;
    expect(lateFeeFor(flat, due, d('2027-02-09'), rupees(100))).toBe(rupees(200));
    expect(lateFeeFor(flat, due, d('2027-04-01'), rupees(100))).toBe(rupees(200));
  });

  it('charges per day with and without a cap', () => {
    const capped = {
      kind: 'perDay',
      amountPerDay: rupees(50),
      graceDays: 0,
      cap: rupees(500),
    } as const;
    expect(lateFeeFor(capped, due, d('2027-02-08'), rupees(1))).toBe(rupees(150));
    expect(lateFeeFor(capped, due, d('2027-03-08'), rupees(1))).toBe(rupees(500));
    const uncapped = { ...capped, cap: null };
    expect(lateFeeFor(uncapped, due, d('2027-03-07'), rupees(1))).toBe(rupees(50 * 30));
  });
});

describe('validateLateFeeRule', () => {
  it('rejects fractional rupees, negatives and bad grace days', () => {
    expect(() => validateLateFeeRule({ kind: 'flat', amount: paise(150), graceDays: 0 })).toThrow(
      MoneyError,
    );
    expect(() =>
      validateLateFeeRule({ kind: 'perDay', amountPerDay: rupees(-1), graceDays: 0, cap: null }),
    ).toThrow(MoneyError);
    expect(() =>
      validateLateFeeRule({ kind: 'perDay', amountPerDay: rupees(1), graceDays: 0, cap: paise(1) }),
    ).toThrow(MoneyError);
    expect(() => validateLateFeeRule({ kind: 'flat', amount: rupees(1), graceDays: -1 })).toThrow(
      MoneyError,
    );
    expect(() => validateLateFeeRule({ kind: 'flat', amount: rupees(1), graceDays: 1.5 })).toThrow(
      MoneyError,
    );
  });
});
