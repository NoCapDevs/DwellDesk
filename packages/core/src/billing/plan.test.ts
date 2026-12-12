import { describe, expect, it } from 'vitest';
import { localDate as d } from '../dates';
import { dueBillPeriods } from './plan';

const base = {
  mode: 'calendar' as const,
  billFrom: null,
  moveOut: null,
  billed: new Set<string>(),
};

describe('dueBillPeriods', () => {
  it('bills every month from joining, and next month from the 25th', () => {
    const r = dueBillPeriods({ ...base, joinDate: d('2026-11-15'), today: d('2026-12-24') });
    expect(r.map((x) => x.from)).toEqual(['2026-11-01', '2026-12-01']);
    const r2 = dueBillPeriods({ ...base, joinDate: d('2026-11-15'), today: d('2026-12-25') });
    expect(r2.map((x) => x.from)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
  });

  it('skips periods already billed', () => {
    const r = dueBillPeriods({
      ...base,
      joinDate: d('2026-11-15'),
      today: d('2026-12-10'),
      billed: new Set(['2026-11-01']),
    });
    expect(r.map((x) => x.from)).toEqual(['2026-12-01']);
  });

  it('starts at bill_from for imported tenants', () => {
    const r = dueBillPeriods({
      ...base,
      joinDate: d('2025-03-10'),
      billFrom: d('2027-01-01'),
      today: d('2026-12-26'),
    });
    expect(r.map((x) => x.from)).toEqual(['2027-01-01']);
  });

  it('stops at the move-out date', () => {
    const r = dueBillPeriods({
      ...base,
      joinDate: d('2026-11-01'),
      moveOut: d('2026-11-20'),
      today: d('2026-12-28'),
    });
    expect(r.map((x) => x.from)).toEqual(['2026-11-01']);
  });

  it('nothing for someone joining more than a week away', () => {
    expect(dueBillPeriods({ ...base, joinDate: d('2027-01-20'), today: d('2026-12-28') })).toEqual(
      [],
    );
  });

  it('anniversary periods follow the join day', () => {
    const r = dueBillPeriods({
      ...base,
      mode: 'anniversary',
      joinDate: d('2026-10-31'),
      today: d('2026-12-01'),
    });
    expect(r.map((x) => [x.from, x.to])).toEqual([
      ['2026-10-31', '2026-11-29'],
      ['2026-11-30', '2026-12-30'],
    ]);
  });
});
