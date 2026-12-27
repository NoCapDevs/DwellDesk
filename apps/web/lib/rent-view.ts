import { localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import { everyRow } from '@/lib/long-lists';
import type { PaymentMethod } from '@/lib/payment-label';
import { receiptNumber } from '@/lib/receipt';
import type { BillName, BillState } from '@/lib/rent-words';
import type { Supabase } from '@/lib/supabase/server';
import { loadViaWhatsApp } from '@/lib/wa/via';

/** One resident's bills and payments, newest first. Owner only by RLS. */
export interface RentLine {
  id: string;
  kind: string;
  description: string;
  amount: Paise;
  cancelled: boolean;
}
export interface RentBill extends BillName {
  id: string;
  periodTo: LocalDate | null;
  total: Paise;
  paid: Paise;
  /** Not approved yet. */
  left: Paise;
  /** Of that, cash the warden recorded. */
  cash: Paise;
  state: BillState;
  lines: RentLine[];
}
export interface RentPayment {
  id: string;
  /** Both parts of one approval have the same. */
  requestId: string | null;
  invoiceId: string | null;
  amount: Paise;
  method: PaymentMethod;
  paidOn: LocalDate;
  sentAt: string;
  decidedAt: string | null;
  note: string | null;
  /** Only on entries from before screenshots: helps to find them in the bank. */
  reference: string | null;
  status: 'pending' | 'confirmed' | 'rejected';
  recordedRole: string;
  rejectReason: string | null;
  /** "R-0007" once confirmed (1.13). */
  receiptNo: string | null;
  /** What was done to it on WhatsApp, by whom and when. */
  via: string[];
}
export interface ResidentMoney {
  bills: RentBill[];
  payments: RentPayment[];
}

const PAYMENT =
  'id, tenancy_id, request_id, invoice_id, amount, method, upi_ref, paid_on, sent_at, decided_at, note, status, recorded_role, reject_reason, handover_id, created_at, receipts(number)' as const;

async function loadPayments(
  supabase: Supabase,
  of: { property_id: string; tenancy_id: string } | { property_id: string; status: 'pending' },
): Promise<(RentPayment & { tenancyId: string })[]> {
  const rows = await everyRow(() => supabase.from('payments').select(PAYMENT).match(of));
  const via = await loadViaWhatsApp(
    supabase,
    rows.flatMap((p) => (p.handover_id ? [p.id, p.handover_id] : [p.id])),
  );
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  return rows.map((p) => ({
    id: p.id,
    tenancyId: p.tenancy_id,
    requestId: p.request_id,
    invoiceId: p.invoice_id,
    amount: p.amount as Paise,
    method: p.method,
    paidOn: localDate(p.paid_on),
    sentAt: p.sent_at ?? p.created_at,
    decidedAt: p.decided_at,
    note: p.note,
    reference: p.upi_ref,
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

/** Payments sent before screenshots came (27 Dec 2026) that the owner hasn't decided. */
export const loadEarlierPayments = (supabase: Supabase, propertyId: string) =>
  loadPayments(supabase, { property_id: propertyId, status: 'pending' });

export async function loadResidentMoney(
  supabase: Supabase,
  propertyId: string,
  tenancyId: string,
): Promise<ResidentMoney> {
  const of = { property_id: propertyId, tenancy_id: tenancyId };
  const [bills, lines, payments] = await Promise.all([
    // A resident has a few bills a month at most: far under 1,000.
    supabase
      .from('bill_status')
      .select(
        'invoice_id, kind, period_from, period_to, due_date, total, paid, left_to_pay, cash, state',
      )
      .match(of)
      .order('due_date', { ascending: false })
      .order('created_at')
      .throwOnError()
      .then((r) => r.data),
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
    bills: bills.map((b): RentBill => ({
      id: b.invoice_id!,
      kind: b.kind!,
      periodFrom: b.period_from ? localDate(b.period_from) : null,
      periodTo: b.period_to ? localDate(b.period_to) : null,
      dueDate: localDate(b.due_date!),
      total: (b.total ?? 0) as Paise,
      paid: (b.paid ?? 0) as Paise,
      left: (b.left_to_pay ?? 0) as Paise,
      cash: (b.cash ?? 0) as Paise,
      state: b.state as BillState,
      lines: lines
        .filter((l) => l.invoice_id === b.invoice_id)
        .map((l) => ({
          id: l.id,
          kind: l.kind,
          description: l.description,
          amount: l.amount as Paise,
          cancelled: cancelled.has(l.id),
        })),
    })),
    payments,
  };
}
