import {
  addDays,
  compare,
  daysInclusive,
  intersect,
  type ClosedRange,
  type DateRange,
  type LocalDate,
} from '../dates';
import { mulDivRoundToRupee, sum, type Paise } from '../money';
import type { BillingPeriod } from './periods';

export class BillingError extends Error {
  override readonly name = 'BillingError';
}

export interface AddOn {
  readonly code: string; // e.g. 'food'
  readonly label: string; // e.g. 'Food'
  readonly monthlyAmount: Paise;
}

/** Rent and add-ons agreed from a date. Runs until the next term's `effectiveFrom`. */
export interface TenancyTerm {
  readonly id: string;
  readonly effectiveFrom: LocalDate;
  readonly monthlyRent: Paise;
  readonly addOns: readonly AddOn[];
}

/** A chargeable stay on a specific bed. Pass only assignments that should be billed. */
export interface ChargeableAssignment {
  readonly id: string;
  readonly bedId: string;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export type InvoiceLineKind = 'rent' | 'addon';

export interface InvoiceLineDraft {
  readonly kind: InvoiceLineKind;
  readonly code: string;
  readonly description: string;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly days: number;
  readonly periodDays: number;
  readonly monthlyAmount: Paise;
  readonly amount: Paise;
  readonly termId: string;
  readonly assignmentId: string;
  readonly bedId: string;
}

export interface BuildInvoiceInput {
  readonly period: BillingPeriod;
  /** Tenancy stay: join date to move-out date (null while staying). */
  readonly stay: DateRange;
  readonly terms: readonly TenancyTerm[];
  readonly assignments: readonly ChargeableAssignment[];
}

export interface InvoiceDraft {
  readonly period: BillingPeriod;
  readonly lines: readonly InvoiceLineDraft[];
  readonly total: Paise;
}

/** Each term runs from its `effectiveFrom` to the day before the next term starts. */
function termRanges(terms: readonly TenancyTerm[]): { term: TenancyTerm; range: DateRange }[] {
  const sorted = [...terms].sort((a, b) => compare(a.effectiveFrom, b.effectiveFrom));
  return sorted.map((term, i) => {
    const next = sorted[i + 1];
    if (next && next.effectiveFrom === term.effectiveFrom) {
      throw new BillingError(`Two terms start on ${term.effectiveFrom}`);
    }
    return {
      term,
      range: { from: term.effectiveFrom, to: next ? addDays(next.effectiveFrom, -1) : null },
    };
  });
}

/** Assignments in date order; throws if any two overlap (one tenancy, one bed at a time). */
function sortedNonOverlapping(
  assignments: readonly ChargeableAssignment[],
): ChargeableAssignment[] {
  const sorted = [...assignments].sort((a, b) => compare(a.from, b.from));
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (prev.to === null || prev.to >= cur.from) {
      throw new BillingError(`Assignments ${prev.id} and ${cur.id} overlap`);
    }
  }
  return sorted;
}

function proRated(monthly: Paise, segment: ClosedRange, period: BillingPeriod): Paise {
  return mulDivRoundToRupee(monthly, daysInclusive(segment.from, segment.to), period.days);
}

/**
 * Build the invoice lines for one period. Splits at every assignment and term change;
 * rounds once per line, half-up to whole rupees. Total is the plain sum of lines.
 */
export function buildInvoice(input: BuildInvoiceInput): InvoiceDraft {
  const { period, stay, terms, assignments } = input;
  if (terms.length === 0) throw new BillingError('A tenancy needs at least one term');
  const sortedAssignments = sortedNonOverlapping(assignments);

  const ranges = termRanges(terms);
  const firstTermFrom = ranges[0]!.term.effectiveFrom;
  const periodRange: ClosedRange = { from: period.from, to: period.to };

  const lines: InvoiceLineDraft[] = [];

  for (const assignment of sortedAssignments) {
    const occupied = intersect(periodRange, stay, assignment);
    if (!occupied) continue;
    if (occupied.from < firstTermFrom) {
      throw new BillingError(`No term covers ${occupied.from}`);
    }

    for (const { term, range } of ranges) {
      const segment = intersect(occupied, range);
      if (!segment) continue;
      const days = daysInclusive(segment.from, segment.to);
      const common = {
        from: segment.from,
        to: segment.to,
        days,
        periodDays: period.days,
        termId: term.id,
        assignmentId: assignment.id,
        bedId: assignment.bedId,
      };

      lines.push({
        ...common,
        kind: 'rent',
        code: 'rent',
        description: 'Rent',
        monthlyAmount: term.monthlyRent,
        amount: proRated(term.monthlyRent, segment, period),
      });

      for (const addOn of term.addOns) {
        if (addOn.monthlyAmount === 0) continue;
        lines.push({
          ...common,
          kind: 'addon',
          code: addOn.code,
          description: addOn.label,
          monthlyAmount: addOn.monthlyAmount,
          amount: proRated(addOn.monthlyAmount, segment, period),
        });
      }
    }
  }

  return { period, lines, total: sum(lines.map((l) => l.amount)) };
}
