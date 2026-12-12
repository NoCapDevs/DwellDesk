import { addDays, maxDate, minDate, type LocalDate } from '../dates';
import { periodsBetween, type BillingMode, type BillingPeriod } from './periods';

/** Bills for a period are created from this many days before it starts (25 Jan for February). */
export const BILL_LEAD_DAYS = 7;

export interface DueBillsInput {
  readonly mode: BillingMode;
  readonly joinDate: LocalDate;
  /** First day to bill from; null = the join date (imports bill from later). */
  readonly billFrom: LocalDate | null;
  readonly moveOut: LocalDate | null;
  readonly today: LocalDate;
  /** Period start dates already billed for this tenancy. */
  readonly billed: ReadonlySet<string>;
  readonly leadDays?: number;
}

/**
 * Rent periods that should have a bill by `today` and don't yet. Anniversary periods are
 * anchored on the join date. Never bills before `billFrom` or after the move-out date.
 */
export function dueBillPeriods(input: DueBillsInput): BillingPeriod[] {
  const start = input.billFrom ? maxDate(input.joinDate, input.billFrom) : input.joinDate;
  const horizon = addDays(input.today, input.leadDays ?? BILL_LEAD_DAYS);
  const end = input.moveOut ? minDate(input.moveOut, horizon) : horizon;
  if (end < start) return [];
  return periodsBetween(input.mode, input.joinDate, start, end).filter(
    (p) => !input.billed.has(p.from),
  );
}
