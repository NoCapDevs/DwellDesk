import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  parseRupeesInput,
  add,
  isNegative,
  max,
  min,
  MoneyError,
  mulDivRoundToRupee,
  paise,
  roundToRupee,
  rupees,
  sub,
  sum,
  ZERO,
} from './money';

describe('paise / rupees', () => {
  it('accepts integers only', () => {
    expect(paise(150)).toBe(150);
    expect(rupees(8500)).toBe(850000);
    expect(() => paise(1.5)).toThrow(MoneyError);
    expect(() => paise(Number.NaN)).toThrow(MoneyError);
    expect(() => rupees(10.5)).toThrow(MoneyError);
    expect(() => paise(Number.MAX_SAFE_INTEGER + 2)).toThrow(MoneyError);
  });

  it('adds, subtracts and compares', () => {
    expect(add(paise(100), paise(250))).toBe(350);
    expect(sum([])).toBe(ZERO);
    expect(sub(paise(100), paise(250))).toBe(-150);
    expect(min(paise(1), paise(2))).toBe(1);
    expect(min(paise(3), paise(2))).toBe(2);
    expect(max(paise(1), paise(2))).toBe(2);
    expect(max(paise(3), paise(2))).toBe(3);
    expect(isNegative(paise(-1))).toBe(true);
    expect(isNegative(ZERO)).toBe(false);
  });
});

describe('mulDivRoundToRupee', () => {
  it('pro-rates ₹8,500 for 12 of 31 days → ₹3,290 (3290.32 rounds down)', () => {
    expect(mulDivRoundToRupee(rupees(8500), 12, 31)).toBe(rupees(3290));
  });

  it('rounds exactly half up', () => {
    // ₹1 × 1/2 = 50 paise → ₹1
    expect(mulDivRoundToRupee(rupees(1), 1, 2)).toBe(rupees(1));
    // 49 paise → ₹0, 50 paise → ₹1, 150 paise → ₹2
    expect(roundToRupee(paise(49))).toBe(0);
    expect(roundToRupee(paise(50))).toBe(100);
    expect(roundToRupee(paise(150))).toBe(200);
  });

  it('rounds negatives symmetrically (away from zero at half)', () => {
    expect(roundToRupee(paise(-50))).toBe(-100);
    expect(roundToRupee(paise(-49))).toBe(-0);
    expect(mulDivRoundToRupee(rupees(10), -1, 4)).toBe(rupees(-3)); // −2.5 → −3
  });

  it('returns zero for zero inputs', () => {
    expect(mulDivRoundToRupee(ZERO, 5, 31)).toBe(0);
    expect(mulDivRoundToRupee(rupees(100), 0, 31)).toBe(0);
  });

  it('rejects bad denominators and fractional factors', () => {
    expect(() => mulDivRoundToRupee(rupees(1), 1, 0)).toThrow(MoneyError);
    expect(() => mulDivRoundToRupee(rupees(1), 1.5, 2)).toThrow(MoneyError);
  });

  it('is within 50 paise of the exact value and a whole rupee (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 50_000_000 }),
        fc.integer({ min: 0, max: 31 }),
        fc.integer({ min: 1, max: 31 }),
        (amount, num, den) => {
          const r = mulDivRoundToRupee(paise(amount), num, den);
          expect(r % 100).toBe(0);
          expect(Math.abs(r * den - amount * num)).toBeLessThanOrEqual(50 * den);
        },
      ),
    );
  });
});

describe('parseRupeesInput', () => {
  it('reads rupees typed the Indian way', () => {
    expect(parseRupeesInput('9,000')).toBe(900000);
    expect(parseRupeesInput('₹ 1,10,500')).toBe(11050000);
    expect(parseRupeesInput('9000.5')).toBe(900050);
    expect(parseRupeesInput('9000.05')).toBe(900005);
  });
  it('refuses anything else', () => {
    for (const bad of ['', '0', 'abc', '9.999', '-5', '1e3', '100000001'])
      expect(parseRupeesInput(bad)).toBeNull();
  });
});
