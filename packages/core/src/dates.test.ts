import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsClamped,
  compare,
  DateError,
  daysInclusive,
  daysInMonth,
  diffDays,
  endOfMonth,
  fromParts,
  intersect,
  isLeapYear,
  localDate as d,
  maxDate,
  minDate,
  startOfMonth,
  todayInKolkata,
} from './dates';

describe('calendar facts', () => {
  it('knows leap years', () => {
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2027)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });

  it('knows month lengths', () => {
    expect(daysInMonth(2027, 1)).toBe(31);
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2027, 4)).toBe(30);
  });
});

describe('parsing', () => {
  it('validates dates', () => {
    expect(d('2027-01-05')).toBe('2027-01-05');
    expect(() => d('2027-02-29')).toThrow(DateError);
    expect(() => d('5 Jan 2027')).toThrow(DateError);
    expect(() => fromParts(2027, 13, 1)).toThrow(DateError);
    expect(() => fromParts(2027, 1, 0)).toThrow(DateError);
    expect(() => fromParts(1800, 1, 1)).toThrow(DateError);
    expect(() => fromParts(2027.5, 1, 1)).toThrow(DateError);
  });
});

describe('arithmetic', () => {
  it('adds days across month, year and leap boundaries', () => {
    expect(addDays(d('2027-01-31'), 1)).toBe('2027-02-01');
    expect(addDays(d('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDays(d('2028-02-28'), 1)).toBe('2028-02-29');
    expect(addDays(d('2027-03-01'), -1)).toBe('2027-02-28');
  });

  it('diffs and counts inclusive days', () => {
    expect(diffDays(d('2027-01-01'), d('2027-02-01'))).toBe(31);
    expect(daysInclusive(d('2027-02-01'), d('2027-02-28'))).toBe(28);
  });

  it('adds months with clamping and an anchor day', () => {
    expect(addMonthsClamped(d('2027-01-31'), 1)).toBe('2027-02-28');
    expect(addMonthsClamped(d('2028-01-31'), 1)).toBe('2028-02-29');
    expect(addMonthsClamped(d('2027-02-28'), 1, 31)).toBe('2027-03-31');
    expect(addMonthsClamped(d('2027-01-15'), -1)).toBe('2026-12-15');
    expect(addMonthsClamped(d('2027-01-15'), 12)).toBe('2028-01-15');
  });

  it('finds month bounds and compares', () => {
    expect(startOfMonth(d('2027-02-14'))).toBe('2027-02-01');
    expect(endOfMonth(d('2028-02-14'))).toBe('2028-02-29');
    expect(compare(d('2027-01-01'), d('2027-01-02'))).toBe(-1);
    expect(compare(d('2027-01-02'), d('2027-01-01'))).toBe(1);
    expect(compare(d('2027-01-01'), d('2027-01-01'))).toBe(0);
    expect(minDate(d('2027-01-01'), d('2027-01-02'))).toBe('2027-01-01');
    expect(maxDate(d('2027-01-01'), d('2027-01-02'))).toBe('2027-01-02');
  });
});

describe('intersect', () => {
  const jan = { from: d('2027-01-01'), to: d('2027-01-31') };
  it('handles open and closed ranges', () => {
    expect(intersect(jan, { from: d('2027-01-20'), to: null })).toEqual({
      from: '2027-01-20',
      to: '2027-01-31',
    });
    expect(intersect(jan, { from: d('2026-12-01'), to: d('2027-01-10') })).toEqual({
      from: '2027-01-01',
      to: '2027-01-10',
    });
    expect(intersect(jan, { from: d('2027-02-01'), to: null })).toBeNull();
  });
});

describe('todayInKolkata', () => {
  it('uses IST, not UTC (fixed clock)', () => {
    // 20:00 UTC on 31 Jan is 01:30 IST on 1 Feb.
    expect(todayInKolkata(new Date('2027-01-31T20:00:00Z'))).toBe('2027-02-01');
    expect(todayInKolkata(new Date('2027-01-31T18:00:00Z'))).toBe('2027-01-31');
  });
});
