import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { localDate } from '../dates';
import type { Paise } from '../money';
import { allocateOldestFirst, type BillTotal } from './allocate';

const p = (n: number) => n as Paise;
const bill = (id: string, due: string, total: number, seq = 0): BillTotal => ({
  id,
  dueDate: localDate(due),
  seq,
  total: p(total),
});

describe('allocateOldestFirst', () => {
  it('pays the oldest bill first, then the next', () => {
    const r = allocateOldestFirst(
      [bill('dec', '2026-12-05', 900000), bill('nov', '2026-11-05', 900000)],
      p(1000000),
    );
    expect(r.bills.map((b) => [b.id, b.paid, b.outstanding])).toEqual([
      ['nov', 900000, 0],
      ['dec', 100000, 800000],
    ]);
    expect(r).toMatchObject({ due: 800000, advance: 0 });
  });

  it('extra money is advance', () => {
    expect(allocateOldestFirst([bill('a', '2026-12-05', 50000)], p(80000))).toMatchObject({
      due: 0,
      advance: 30000,
    });
  });

  it('same due date: creation order', () => {
    const r = allocateOldestFirst(
      [bill('b', '2026-12-05', 1000, 2), bill('a', '2026-12-05', 1000, 1)],
      p(1000),
    );
    expect(r.bills[0]).toMatchObject({ id: 'a', paid: 1000 });
  });

  it('a bill that nets below zero adds to the money available', () => {
    const r = allocateOldestFirst(
      [bill('a', '2026-12-05', 1000), bill('c', '2026-12-01', -400)],
      p(0),
    );
    expect(r.bills.find((b) => b.id === 'a')).toMatchObject({ paid: 400, outstanding: 600 });
    expect(r.bills.find((b) => b.id === 'c')).toMatchObject({ paid: 0, outstanding: 0 });
  });

  it('refuses a negative or fractional amount paid', () => {
    expect(() => allocateOldestFirst([], p(-1))).toThrow(RangeError);
    expect(() => allocateOldestFirst([], p(1.5))).toThrow(RangeError);
  });

  const bills = fc.array(
    fc.record({
      id: fc.uuid(),
      dueDate: fc
        .integer({ min: 1, max: 28 })
        .map((d) => localDate(`2026-12-${String(d).padStart(2, '0')}`)),
      seq: fc.nat(),
      total: fc.integer({ min: -50000, max: 2000000 }).map(p),
    }),
    { maxLength: 12 },
  );

  it('never applies more than was paid; money is conserved', () => {
    fc.assert(
      fc.property(bills, fc.nat({ max: 5000000 }), (bs, paid) => {
        const r = allocateOldestFirst(bs, p(paid));
        const credit = bs.reduce((a, b) => (b.total < 0 ? a - b.total : a), 0);
        const applied = r.bills.reduce((a, b) => a + b.paid, 0);
        const owed = bs.reduce((a, b) => a + Math.max(b.total, 0), 0);
        expect(applied).toBeLessThanOrEqual(paid + credit);
        expect(applied + r.advance).toBe(paid + credit);
        expect(r.due).toBe(owed - applied);
        for (const b of r.bills) {
          expect(b.paid).toBeGreaterThanOrEqual(0);
          expect(b.outstanding).toBeGreaterThanOrEqual(0);
        }
      }),
    );
  });

  it('a later bill is paid only when every earlier one is paid in full', () => {
    fc.assert(
      fc.property(bills, fc.nat({ max: 5000000 }), (bs, paid) => {
        const r = allocateOldestFirst(bs, p(paid));
        let sawUnpaid = false;
        for (const b of r.bills) {
          if (sawUnpaid) expect(b.paid).toBe(0);
          if (b.outstanding > 0) sawUnpaid = true;
        }
      }),
    );
  });
});
