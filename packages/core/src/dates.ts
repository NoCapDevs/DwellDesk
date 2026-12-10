/**
 * Business dates. A `LocalDate` is a `YYYY-MM-DD` string meaning a calendar day in
 * Asia/Kolkata. Arithmetic is done on UTC midnights so the host time zone never matters.
 */
declare const localDateBrand: unique symbol;
export type LocalDate = string & { readonly [localDateBrand]: 'LocalDate' };

export const BUSINESS_TIME_ZONE = 'Asia/Kolkata';
const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export class DateError extends Error {
  override readonly name = 'DateError';
}

export interface DateParts {
  readonly year: number;
  readonly month: number; // 1–12
  readonly day: number; // 1–31
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

export function fromParts(year: number, month: number, day: number): LocalDate {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month)
  ) {
    throw new DateError(`Invalid date ${year}-${month}-${day}`);
  }
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}` as LocalDate;
}

/** Parse and validate a `YYYY-MM-DD` string. */
export function localDate(value: string): LocalDate {
  const match = ISO_DATE.exec(value);
  if (!match) throw new DateError(`Expected YYYY-MM-DD, got "${value}"`);
  return fromParts(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function toParts(date: LocalDate): DateParts {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

function toEpochDay(date: LocalDate): number {
  const { year, month, day } = toParts(date);
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

function fromEpochDay(epochDay: number): LocalDate {
  const d = new Date(epochDay * MS_PER_DAY);
  return fromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromEpochDay(toEpochDay(date) + days);
}

/** `b − a` in days. */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return toEpochDay(b) - toEpochDay(a);
}

/** Days in an inclusive range. */
export function daysInclusive(from: LocalDate, to: LocalDate): number {
  return diffDays(from, to) + 1;
}

export function compare(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0; // ISO strings sort chronologically
}

export const minDate = (a: LocalDate, b: LocalDate): LocalDate => (a <= b ? a : b);
export const maxDate = (a: LocalDate, b: LocalDate): LocalDate => (a >= b ? a : b);

/**
 * Add calendar months, clamping the day to the target month's length.
 * `anchorDay` lets repeated additions keep the original day (31 Jan → 28 Feb → 31 Mar).
 */
export function addMonthsClamped(date: LocalDate, months: number, anchorDay?: number): LocalDate {
  const { year, month, day } = toParts(date);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return fromParts(y, m, Math.min(anchorDay ?? day, daysInMonth(y, m)));
}

export function startOfMonth(date: LocalDate): LocalDate {
  const { year, month } = toParts(date);
  return fromParts(year, month, 1);
}

export function endOfMonth(date: LocalDate): LocalDate {
  const { year, month } = toParts(date);
  return fromParts(year, month, daysInMonth(year, month));
}

/** Today's business date in Asia/Kolkata for a given instant. Inject `now` for testability. */
export function todayInKolkata(now: Date): LocalDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return localDate(parts);
}

/** Inclusive date range. `to: null` means open-ended (still ongoing). */
export interface DateRange {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export interface ClosedRange {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** Intersection of a closed range with any number of (possibly open) ranges; null if empty. */
export function intersect(base: ClosedRange, ...others: readonly DateRange[]): ClosedRange | null {
  let from = base.from;
  let to = base.to;
  for (const r of others) {
    from = maxDate(from, r.from);
    if (r.to !== null) to = minDate(to, r.to);
  }
  return from <= to ? { from, to } : null;
}
