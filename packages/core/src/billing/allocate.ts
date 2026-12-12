import { compare, type LocalDate } from '../dates';
import { ZERO, type Paise } from '../money';

/** One bill's total (sum of its lines; can be ≤ 0 when every charge was cancelled). */
export interface BillTotal {
  readonly id: string;
  readonly dueDate: LocalDate;
  /** Tie-break for bills due the same day: creation order. */
  readonly seq: number;
  readonly total: Paise;
}

export interface BillAllocation {
  readonly id: string;
  readonly total: Paise;
  readonly paid: Paise;
  readonly outstanding: Paise;
}

export interface Allocation {
  readonly bills: readonly BillAllocation[];
  /** Money beyond everything billed; used by the next bill. */
  readonly advance: Paise;
  readonly due: Paise;
}

/**
 * Spread confirmed payments over bills, oldest due date first (spec 2026-12-13, same rule as
 * the `invoice_balances` view). Bills that net below zero add to the money available.
 */
export function allocateOldestFirst(bills: readonly BillTotal[], confirmedPaid: Paise): Allocation {
  if (!Number.isInteger(confirmedPaid) || confirmedPaid < 0) {
    throw new RangeError('Paid must be a non-negative whole number of paise');
  }
  const credit = bills.reduce((acc, b) => (b.total < 0 ? acc - b.total : acc), 0);
  let available = confirmedPaid + credit;
  const sorted = [...bills].sort((a, b) => compare(a.dueDate, b.dueDate) || a.seq - b.seq);

  const out: BillAllocation[] = sorted.map((b) => {
    const owed = Math.max(b.total, 0);
    const paid = Math.min(owed, available);
    available -= paid;
    return { id: b.id, total: b.total, paid: paid as Paise, outstanding: (owed - paid) as Paise };
  });
  const due = out.reduce((acc, b) => acc + b.outstanding, 0) as Paise;
  return { bills: out, advance: (available > 0 ? available : ZERO) as Paise, due };
}
