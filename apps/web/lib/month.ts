import type { LocalDate } from '@dwelldesk/core';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** "December" for a business date "2026-12-19". */
export function monthName(date: LocalDate): string {
  return MONTHS[Number(date.slice(5, 7)) - 1]!;
}
