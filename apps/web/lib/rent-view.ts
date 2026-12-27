import { compare, formatDate, localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import { businessToday, loadBoard } from '@/lib/bed-board';
import { placesOf } from '@/lib/bed-board-model';
import { everyRow } from '@/lib/long-lists';
import type { PaymentMethod } from '@/lib/payment-label';
import { receiptNumber } from '@/lib/receipt';
import { loadRentFacts } from '@/lib/rent-facts';
import type { Supabase } from '@/lib/supabase/server';
import { loadViaWhatsApp } from '@/lib/wa/via';

/** What the owner's Rent screen shows for one building. Owner-only by RLS. */
export interface RentLine {
  id: string;
  kind: string;
  description: string;
  amount: Paise;
  cancelled: boolean;
}
export interface RentBill {
  id: string;
  kind: 'rent' | 'one_off' | 'opening' | 'deposit';
  periodFrom: LocalDate | null;
  periodTo: LocalDate | null;
  dueDate: LocalDate;
  total: Paise;
  paid: Paise;
  outstanding: Paise;
  lines: RentLine[];
}
export interface RentPayment {
  id: string;
  amount: Paise;
  method: PaymentMethod;
  upiRef: string | null;
  paidOn: LocalDate;
  note: string | null;
  status: 'pending' | 'confirmed' | 'rejected';
  recordedRole: string;
  rejectReason: string | null;
  /** "R-0007" once confirmed (1.13). */
  receiptNo: string | null;
  /** What was done to it on WhatsApp, by whom and when. */
  via: string[];
}
export interface WaitingPayment extends RentPayment {
  tenantName: string;
  place: string;
}
export interface RentTenant {
  tenancyId: string;
  name: string;
  place: string;
  due: Paise;
  advance: Paise;
  oldestDue: LocalDate | null;
}
export interface RentView {
  collectedThisMonth: Paise;
  totalDue: Paise;
  overdue: Paise;
  pending: WaitingPayment[];
  tenants: RentTenant[];
  /** Cash each warden wrote down that the owner hasn't confirmed or rejected; handovers included. */
  cashWithWardens: { id: string; name: string; count: number; amount: Paise }[];
}
/** One resident's bills and payments, newest first: read when the owner opens them. */
export interface ResidentMoney {
  bills: RentBill[];
  payments: RentPayment[];
}

const PAYMENT =
  'id, tenancy_id, amount, method, upi_ref, paid_on, note, status, recorded_role, reject_reason, handover_id, created_at, receipts(number)' as const;

/** Payments of a PG or a resident, newest first, with what was done to them on WhatsApp. */
async function loadPayments(
  supabase: Supabase,
  of: { property_id: string; tenancy_id: string } | { property_id: string; status: 'pending' },
): Promise<(RentPayment & { tenancyId: string })[]> {
  const rows = await everyRow(() => supabase.from('payments').select(PAYMENT).match(of));
  const via = await loadViaWhatsApp(
    supabase,
    rows.flatMap((p) => (p.handover_id ? [p.id, p.handover_id] : [p.id])),
  );
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return rows.map((p) => ({
    id: p.id,
    tenancyId: p.tenancy_id,
    amount: p.amount as Paise,
    method: p.method,
    upiRef: p.upi_ref,
    paidOn: localDate(p.paid_on),
    note: p.note,
    status: p.status,
    recordedRole: p.recorded_role,
    rejectReason: p.reject_reason,
    receiptNo: p.receipts ? receiptNumber(p.receipts.number) : null,
    via: [
      ...(via.get(p.id) ?? []),
      // Approved with the rest of its handover, unless it was sent back before.
      ...(p.handover_id && p.status === 'confirmed' ? (via.get(p.handover_id) ?? []) : []),
    ],
  }));
}

export async function loadRentView(supabase: Supabase, propertyId: string): Promise<RentView> {
  const [facts, floors, waiting] = await Promise.all([
    loadRentFacts(supabase, propertyId),
    loadBoard(supabase, propertyId),
    loadPayments(supabase, { property_id: propertyId, status: 'pending' }),
  ]);

  const today = businessToday();
  const places = placesOf(floors);
  const people = new Map(facts.people.map((p) => [p.id, p]));
  const placeOf = (tenancyId: string) => {
    const place = places.get(tenancyId)?.place;
    if (place) return place;
    // The board names only the first of several people who booked the same bed.
    const joins = people.get(tenancyId)?.join_date;
    return joins && compare(joins, today) > 0 ? `Joining ${formatDate(joins)}` : 'Moved out';
  };

  return {
    collectedThisMonth: facts.collected,
    totalDue: facts.due,
    overdue: facts.late,
    pending: waiting.map((p) => ({
      ...p,
      tenantName: people.get(p.tenancyId)?.name ?? '',
      place: placeOf(p.tenancyId),
    })),
    tenants: facts.people
      .map((p) => ({
        tenancyId: p.id,
        name: p.name,
        place: placeOf(p.id),
        due: p.due,
        advance: p.advance,
        oldestDue: p.oldest_due,
      }))
      .sort((a, b) => b.due - a.due || a.place.localeCompare(b.place)),
    cashWithWardens: facts.cash
      .map((c) => ({
        id: c.id ?? '',
        name: c.name?.split(/\s+/)[0] ?? 'Warden',
        count: c.count,
        amount: c.amount,
      }))
      .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
  };
}

export async function loadResidentMoney(
  supabase: Supabase,
  propertyId: string,
  tenancyId: string,
): Promise<ResidentMoney> {
  const of = { property_id: propertyId, tenancy_id: tenancyId };
  const [bills, lines, payments] = await Promise.all([
    everyRow(() =>
      supabase
        .from('invoice_balances')
        .select('id, kind, period_from, period_to, due_date, total, paid_amount, outstanding')
        .match(of),
    ),
    everyRow(() =>
      supabase
        .from('invoice_lines')
        .select('id, invoice_id, kind, description, amount, cancels_line_id')
        .eq('tenancy_id', tenancyId),
    ),
    loadPayments(supabase, of),
  ]);
  const cancelled = new Set(lines.map((l) => l.cancels_line_id));
  return {
    bills: bills
      .map((b): RentBill => ({
        id: b.id!,
        kind: b.kind!,
        periodFrom: b.period_from ? localDate(b.period_from) : null,
        periodTo: b.period_to ? localDate(b.period_to) : null,
        dueDate: localDate(b.due_date!),
        total: (b.total ?? 0) as Paise,
        paid: (b.paid_amount ?? 0) as Paise,
        outstanding: (b.outstanding ?? 0) as Paise,
        lines: lines
          .filter((l) => l.invoice_id === b.id)
          .map((l) => ({
            id: l.id,
            kind: l.kind,
            description: l.description,
            amount: l.amount as Paise,
            cancelled: cancelled.has(l.id),
          })),
      }))
      // Bills of the same day stay in the order they were added.
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate)),
    payments,
  };
}
