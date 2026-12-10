import {
  addDays,
  addMonthsClamped,
  daysInclusive,
  daysInMonth,
  endOfMonth,
  fromParts,
  startOfMonth,
  toParts,
  type LocalDate,
} from '../dates';

export type BillingMode = 'calendar' | 'anniversary';

/** One billing period. `from` is the period's identity (invoices are unique per tenancy + from). */
export interface BillingPeriod {
  readonly mode: BillingMode;
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** Real number of days in the period (28–31). The pro-rata denominator. */
  readonly days: number;
}

function makePeriod(mode: BillingMode, from: LocalDate, to: LocalDate): BillingPeriod {
  return { mode, from, to, days: daysInclusive(from, to) };
}

/**
 * The billing period containing `date`.
 * - calendar: the calendar month.
 * - anniversary: starts on the anchor's day-of-month (clamped to month length).
 */
export function periodFor(mode: BillingMode, anchor: LocalDate, date: LocalDate): BillingPeriod {
  if (mode === 'calendar') {
    return makePeriod(mode, startOfMonth(date), endOfMonth(date));
  }
  const anchorDay = toParts(anchor).day;
  const { year, month } = toParts(date);
  let start = fromParts(year, month, Math.min(anchorDay, daysInMonth(year, month)));
  if (start > date) start = addMonthsClamped(start, -1, anchorDay);
  const nextStart = addMonthsClamped(start, 1, anchorDay);
  return makePeriod(mode, start, addDays(nextStart, -1));
}

/** The period right after `period`. */
export function nextPeriod(period: BillingPeriod, anchor: LocalDate): BillingPeriod {
  return periodFor(period.mode, anchor, addDays(period.to, 1));
}

/** All periods overlapping the inclusive range [from, to], in order. */
export function periodsBetween(
  mode: BillingMode,
  anchor: LocalDate,
  from: LocalDate,
  to: LocalDate,
): BillingPeriod[] {
  const periods: BillingPeriod[] = [];
  let p = periodFor(mode, anchor, from);
  while (p.from <= to) {
    periods.push(p);
    p = nextPeriod(p, anchor);
  }
  return periods;
}

/**
 * Due date for a period.
 * - calendar: the property's due day in that month (clamped, so 31 → 28 Feb).
 * - anniversary: the period's first day.
 */
export function dueDateFor(period: BillingPeriod, dueDay: number): LocalDate {
  if (period.mode === 'anniversary') return period.from;
  const { year, month } = toParts(period.from);
  return fromParts(year, month, Math.min(Math.max(1, dueDay), daysInMonth(year, month)));
}
