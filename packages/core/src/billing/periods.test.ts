import { describe, expect, it } from 'vitest';
import { localDate as d } from '../dates';
import { dueDateFor, nextPeriod, periodFor, periodsBetween } from './periods';

describe('calendar periods', () => {
  it('is the calendar month', () => {
    expect(periodFor('calendar', d('2027-01-20'), d('2027-02-10'))).toEqual({
      mode: 'calendar',
      from: '2027-02-01',
      to: '2027-02-28',
      days: 28,
    });
    expect(periodFor('calendar', d('2027-01-20'), d('2028-02-29')).days).toBe(29);
  });

  it('clamps the due day to the month', () => {
    const feb = periodFor('calendar', d('2027-01-01'), d('2027-02-01'));
    expect(dueDateFor(feb, 31)).toBe('2027-02-28');
    expect(dueDateFor(feb, 5)).toBe('2027-02-05');
    expect(dueDateFor(feb, 0)).toBe('2027-02-01');
  });
});

describe('anniversary periods', () => {
  const join = d('2027-01-31');

  it('starts on the join day, clamped for short months', () => {
    const p1 = periodFor('anniversary', join, d('2027-01-31'));
    expect(p1).toMatchObject({ from: '2027-01-31', to: '2027-02-27', days: 28 });
    const p2 = nextPeriod(p1, join);
    expect(p2).toMatchObject({ from: '2027-02-28', to: '2027-03-30', days: 31 });
    const p3 = nextPeriod(p2, join);
    expect(p3).toMatchObject({ from: '2027-03-31', to: '2027-04-29', days: 30 });
  });

  it('finds the period for a date before this month’s anniversary', () => {
    expect(periodFor('anniversary', d('2027-01-20'), d('2027-03-10'))).toMatchObject({
      from: '2027-02-20',
      to: '2027-03-19',
      days: 28,
    });
  });

  it('handles leap February', () => {
    expect(periodFor('anniversary', d('2028-01-29'), d('2028-02-29'))).toMatchObject({
      from: '2028-02-29',
      to: '2028-03-28',
      days: 29,
    });
  });

  it('is due on the period start', () => {
    const p = periodFor('anniversary', d('2027-01-20'), d('2027-03-10'));
    expect(dueDateFor(p, 5)).toBe('2027-02-20');
  });
});

describe('periodsBetween', () => {
  it('lists contiguous periods covering the range', () => {
    const ps = periodsBetween('calendar', d('2027-01-20'), d('2027-01-20'), d('2027-03-01'));
    expect(ps.map((p) => p.from)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
    for (let i = 1; i < ps.length; i++) {
      expect(ps[i]!.from > ps[i - 1]!.to).toBe(true);
    }
  });

  it('covers a full year of anniversary periods with no gaps', () => {
    const join = d('2027-01-31');
    const ps = periodsBetween('anniversary', join, join, d('2028-01-30'));
    expect(ps).toHaveLength(12);
    const total = ps.reduce((n, p) => n + p.days, 0);
    expect(total).toBe(365);
  });
});
