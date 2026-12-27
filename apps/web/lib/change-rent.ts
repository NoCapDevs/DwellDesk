import {
  addDays,
  buildInvoice,
  daysInclusive,
  maxDate,
  type LocalDate,
  type Paise,
} from '@dwelldesk/core';

/**
 * "Change rent or late fee": what each bill becomes. The page shows it before saving, and the server
 * works it out again from the database. Spec: docs/specs/2026-12-27-rent-proof/spec.md
 */
export interface ChangeStay {
  joinDate: LocalDate;
  billFrom: LocalDate | null;
  moveOut: LocalDate | null;
  beds: { id: string; bedId: string; from: LocalDate; to: LocalDate | null }[];
}
export interface ChangeBill {
  id: string;
  from: LocalDate;
  to: LocalDate;
  left: Paise;
  total: Paise;
  lines: { kind: string; amount: Paise; cancelled: boolean }[];
}
export interface ChangeInput {
  stay: ChangeStay;
  /** Rent bills, in any order. */
  bills: ChangeBill[];
  /** The bill the owner is looking at; null: none is unpaid, so the rent changes from the next one. */
  billId: string | null;
  /** The new monthly rent; null: no change. */
  rent: Paise | null;
  onwards: boolean;
  removeLateFee: boolean;
}
export interface Change {
  /** New rent lines, one entry per bill, as `change_bill` takes them. */
  bills: {
    invoice_id: string;
    lines: { description: string; from: LocalDate; to: LocalDate; amount: Paise }[];
  }[];
  /** "Onwards": the first day the new rent counts from. */
  from: LocalDate | null;
  /** The new total of the bill they are looking at. */
  newTotal: Paise | null;
}

const live = (b: ChangeBill, kind: string) =>
  b.lines.filter((l) => l.kind === kind && !l.cancelled).reduce((s, l) => s + l.amount, 0);

function rentLines(i: ChangeInput, b: ChangeBill, rent: Paise) {
  return buildInvoice({
    // The whole period's days: a stay that starts part-way pays by days, as every bill does.
    period: { mode: 'calendar', from: b.from, to: b.to, days: daysInclusive(b.from, b.to) },
    stay: { from: i.stay.billFrom ?? i.stay.joinDate, to: i.stay.moveOut },
    terms: [{ id: 'new', effectiveFrom: i.stay.joinDate, monthlyRent: rent, addOns: [] }],
    assignments: i.stay.beds,
  })
    .lines.filter((l) => l.kind === 'rent' && l.amount > 0)
    .map((l) => ({ description: 'Rent', from: l.from, to: l.to, amount: l.amount }));
}

export function changeRent(i: ChangeInput): Change {
  const start = i.stay.billFrom ?? i.stay.joinDate;
  const byDate = [...i.bills].sort((a, b) => a.from.localeCompare(b.from));
  const bill = byDate.find((b) => b.id === i.billId) ?? null;
  const last = byDate.at(-1);
  const from = maxDate(bill?.from ?? (last ? addDays(last.to, 1) : start), start);

  const changed =
    i.rent === null
      ? []
      : byDate.filter(
          (b) =>
            b.left > 0 && (b.id === i.billId || (i.onwards && bill !== null && b.from > bill.from)),
        );
  const bills = changed.map((b) => ({ invoice_id: b.id, lines: rentLines(i, b, i.rent!) }));

  let newTotal: number | null = null;
  if (bill) {
    newTotal = bill.total;
    const mine = bills.find((b) => b.invoice_id === bill.id);
    if (mine) newTotal += mine.lines.reduce((s, l) => s + l.amount, 0) - live(bill, 'rent');
    if (i.removeLateFee) newTotal -= live(bill, 'late_fee');
  }
  return {
    bills,
    from: i.rent !== null && (i.onwards || !bill) ? from : null,
    newTotal: newTotal as Paise | null,
  };
}

export const lateFeeOf = (b: ChangeBill) => live(b, 'late_fee') as Paise;
export const rentOf = (b: ChangeBill) => live(b, 'rent') as Paise;
