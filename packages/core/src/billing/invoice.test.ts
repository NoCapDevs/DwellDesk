import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { addDays, fromParts, localDate as d, type LocalDate } from '../dates';
import { paise, rupees, sum } from '../money';
import { BillingError, buildInvoice, type TenancyTerm } from './invoice';
import { periodFor } from './periods';

const term = (
  id: string,
  from: string,
  rent: number,
  addOns: TenancyTerm['addOns'] = [],
): TenancyTerm => ({ id, effectiveFrom: d(from), monthlyRent: rupees(rent), addOns });

const bed = (id: string, from: string, to: string | null = null) => ({
  id,
  bedId: `bed-${id}`,
  from: d(from),
  to: to === null ? null : d(to),
});

const jan = periodFor('calendar', d('2027-01-01'), d('2027-01-15'));
const feb = periodFor('calendar', d('2027-01-01'), d('2027-02-15'));

describe('buildInvoice', () => {
  it('charges exactly the monthly rent for a full month', () => {
    const inv = buildInvoice({
      period: feb,
      stay: { from: d('2026-10-01'), to: null },
      terms: [term('t1', '2026-10-01', 8500)],
      assignments: [bed('a1', '2026-10-01')],
    });
    expect(inv.lines).toHaveLength(1);
    expect(inv.total).toBe(rupees(8500));
  });

  it('pro-rates the first month (joins 20 Jan: 12/31 days)', () => {
    const inv = buildInvoice({
      period: jan,
      stay: { from: d('2027-01-20'), to: null },
      terms: [
        term('t1', '2027-01-20', 8500, [
          { code: 'food', label: 'Food', monthlyAmount: rupees(3000) },
        ]),
      ],
      assignments: [bed('a1', '2027-01-20')],
    });
    expect(inv.lines.map((l) => [l.code, l.days, l.amount])).toEqual([
      ['rent', 12, rupees(3290)], // 3290.32
      ['food', 12, rupees(1161)], // 1161.29
    ]);
    expect(inv.total).toBe(rupees(4451));
  });

  it('splits at a rent change mid-month', () => {
    const inv = buildInvoice({
      period: jan,
      stay: { from: d('2026-06-01'), to: null },
      terms: [term('t2', '2027-01-16', 9000), term('t1', '2026-06-01', 8000)],
      assignments: [bed('a1', '2026-06-01')],
    });
    expect(inv.lines.map((l) => [l.termId, l.from, l.to, l.amount])).toEqual([
      ['t1', '2027-01-01', '2027-01-15', rupees(3871)], // 3870.97
      ['t2', '2027-01-16', '2027-01-31', rupees(4645)], // 4645.16
    ]);
  });

  it('splits at a room transfer and stops at move-out', () => {
    const inv = buildInvoice({
      period: jan,
      stay: { from: d('2026-06-01'), to: d('2027-01-25') },
      terms: [term('t1', '2026-06-01', 6200)],
      assignments: [bed('a1', '2026-06-01', '2027-01-10'), bed('a2', '2027-01-11')],
    });
    expect(inv.lines.map((l) => [l.bedId, l.days, l.amount])).toEqual([
      ['bed-a1', 10, rupees(2000)],
      ['bed-a2', 15, rupees(3000)],
    ]);
  });

  it('ignores terms that ended before the period', () => {
    const inv = buildInvoice({
      period: jan,
      stay: { from: d('2026-06-01'), to: null },
      terms: [term('t1', '2026-06-01', 7000), term('t2', '2026-12-01', 7500)],
      assignments: [bed('a1', '2026-06-01')],
    });
    expect(inv.lines.map((l) => [l.termId, l.amount])).toEqual([['t2', rupees(7500)]]);
  });

  it('skips zero add-ons and assignments outside the period', () => {
    const inv = buildInvoice({
      period: feb,
      stay: { from: d('2026-06-01'), to: null },
      terms: [
        term('t1', '2026-06-01', 7000, [{ code: 'wifi', label: 'Wi-Fi', monthlyAmount: paise(0) }]),
      ],
      assignments: [bed('old', '2026-06-01', '2026-12-31'), bed('a1', '2027-01-01')],
    });
    expect(inv.lines).toHaveLength(1);
    expect(inv.lines[0]!.assignmentId).toBe('a1');
  });

  it('rejects invalid inputs', () => {
    const base = { period: jan, stay: { from: d('2027-01-01'), to: null } } as const;
    expect(() => buildInvoice({ ...base, terms: [], assignments: [] })).toThrow(BillingError);
    expect(() =>
      buildInvoice({
        ...base,
        terms: [term('t1', '2027-01-10', 1000)],
        assignments: [bed('a1', '2027-01-01')],
      }),
    ).toThrow(/No term covers/);
    expect(() =>
      buildInvoice({
        ...base,
        terms: [term('t1', '2027-01-01', 1000), term('t2', '2027-01-01', 2000)],
        assignments: [bed('a1', '2027-01-01')],
      }),
    ).toThrow(/Two terms/);
    expect(() =>
      buildInvoice({
        ...base,
        terms: [term('t1', '2027-01-01', 1000)],
        assignments: [bed('a1', '2027-01-01'), bed('a2', '2027-01-05')],
      }),
    ).toThrow(/overlap/);
    expect(() =>
      buildInvoice({
        ...base,
        terms: [term('t1', '2027-01-01', 1000)],
        assignments: [bed('a2', '2027-01-15'), bed('a1', '2027-01-01', '2027-01-15')],
      }),
    ).toThrow(/overlap/);
  });
});

// ---------- property tests ----------

const arbDate = fc
  .record({
    year: fc.integer({ min: 2026, max: 2029 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 31 }),
  })
  .map(({ year, month, day }) => {
    const max = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return fromParts(year, month, Math.min(day, max));
  });

const arbRent = fc.integer({ min: 0, max: 100_000 }).map((r) => rupees(r));
const arbMode = fc.constantFrom('calendar' as const, 'anniversary' as const);

describe('invoice invariants (fast-check)', () => {
  it('full occupancy of a single term → exactly the monthly rent; days sum to period', () => {
    fc.assert(
      fc.property(arbMode, arbDate, arbDate, arbRent, (mode, anchor, date, rent) => {
        const period = periodFor(mode, anchor, date);
        const inv = buildInvoice({
          period,
          stay: { from: addDays(period.from, -400), to: null },
          terms: [
            { id: 't', effectiveFrom: addDays(period.from, -400), monthlyRent: rent, addOns: [] },
          ],
          assignments: [{ id: 'a', bedId: 'b', from: addDays(period.from, -400), to: null }],
        });
        expect(inv.total).toBe(rent);
        expect(inv.lines.reduce((n, l) => n + l.days, 0)).toBe(period.days);
      }),
    );
  });

  it('lines are whole rupees, ≤ monthly amount, and total = Σ lines', () => {
    fc.assert(
      fc.property(
        arbMode,
        arbDate,
        arbDate,
        arbRent,
        arbRent,
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 0, max: 30 }),
        (mode, anchor, date, rentA, rentB, joinOffset, changeOffset) => {
          const period = periodFor(mode, anchor, date);
          const join = addDays(period.from, Math.min(joinOffset, period.days - 1));
          const change = addDays(period.from, Math.min(changeOffset, period.days - 1));
          const terms: TenancyTerm[] = [
            {
              id: 'a',
              effectiveFrom: join < change ? join : addDays(join, -1),
              monthlyRent: rentA,
              addOns: [],
            },
          ];
          if (change > join)
            terms.push({ id: 'b', effectiveFrom: change, monthlyRent: rentB, addOns: [] });
          const inv = buildInvoice({
            period,
            stay: { from: join, to: null },
            terms,
            assignments: [{ id: 'x', bedId: 'b', from: join, to: null }],
          });
          for (const l of inv.lines) {
            expect(l.amount % 100).toBe(0);
            expect(l.amount).toBeGreaterThanOrEqual(0);
            expect(l.amount).toBeLessThanOrEqual(l.monthlyAmount);
          }
          expect(inv.total).toBe(sum(inv.lines.map((l) => l.amount)));
          // Rounding bound: within 50 paise per line of the exact pro-rata.
          const exactTimesDays = inv.lines.reduce((n, l) => n + l.monthlyAmount * l.days, 0);
          expect(Math.abs(inv.total * period.days - exactTimesDays)).toBeLessThanOrEqual(
            50 * period.days * inv.lines.length,
          );
        },
      ),
    );
  });

  it('pro-rata is monotonic in days occupied', () => {
    fc.assert(
      fc.property(arbDate, arbRent, fc.integer({ min: 0, max: 29 }), (date, rent, offset) => {
        const period = periodFor('calendar', date, date);
        const charge = (join: LocalDate) =>
          buildInvoice({
            period,
            stay: { from: join, to: null },
            terms: [{ id: 't', effectiveFrom: period.from, monthlyRent: rent, addOns: [] }],
            assignments: [{ id: 'a', bedId: 'b', from: join, to: null }],
          }).total;
        const o = Math.min(offset, period.days - 2);
        expect(charge(addDays(period.from, o))).toBeGreaterThanOrEqual(
          charge(addDays(period.from, o + 1)),
        );
      }),
    );
  });
});
