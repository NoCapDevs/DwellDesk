import { endOfMonth, localDate, startOfMonth, type LocalDate, type Paise } from '@dwelldesk/core';
import { receiptNumber } from '@/lib/receipt';
import { loadBoard } from '@/lib/bed-board';
import { loadViaWhatsApp } from '@/lib/wa/via';
import type { Supabase } from '@/lib/supabase/server';
import type { PaymentMethod } from '@/lib/payment-label';

/** Everything the owner's Rent screen shows for one building. Owner-only by RLS. */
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
  tenancyId: string;
  tenantName: string;
  place: string;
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
export interface RentTenant {
  tenancyId: string;
  name: string;
  phone: string;
  place: string;
  due: Paise;
  advance: Paise;
  oldestDue: LocalDate | null;
  bills: RentBill[];
  payments: RentPayment[];
}
export interface RentView {
  collectedThisMonth: Paise;
  totalDue: Paise;
  overdue: Paise;
  pending: RentPayment[];
  tenants: RentTenant[];
  /** Cash each warden wrote down that the owner hasn't confirmed or rejected; handovers included. */
  cashWithWardens: { id: string; name: string; count: number; amount: Paise }[];
}

export async function loadRentView(
  supabase: Supabase,
  propertyId: string,
  today: LocalDate,
  orgId: string,
): Promise<RentView> {
  const [floors, tenancies, balances, bills, payments, via] = await Promise.all([
    loadBoard(supabase, propertyId),
    supabase
      .from('tenancies')
      .select('id, tenants(full_name, phone)')
      .eq('property_id', propertyId)
      .eq('status', 'active'),
    supabase
      .from('tenancy_balances')
      .select('tenancy_id, due, advance, oldest_due')
      .eq('property_id', propertyId),
    supabase
      .from('invoice_balances')
      .select(
        'id, tenancy_id, kind, period_from, period_to, due_date, total, paid_amount, outstanding',
      )
      .eq('property_id', propertyId)
      .order('due_date', { ascending: false }),
    supabase
      .from('payments')
      .select(
        'id, tenancy_id, amount, method, upi_ref, paid_on, note, status, recorded_by, recorded_role, reject_reason, handover_id, receipts(number)',
      )
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false }),
    loadViaWhatsApp(supabase, orgId),
  ]);
  for (const r of [tenancies, balances, bills, payments]) if (r.error) throw r.error;

  const ids = tenancies.data!.map((t) => t.id);
  const { data: lines, error: lErr } = ids.length
    ? await supabase
        .from('invoice_lines')
        .select('id, invoice_id, kind, description, amount, cancels_line_id')
        .in('tenancy_id', ids)
        .order('created_at')
    : { data: [], error: null };
  if (lErr) throw lErr;
  const cancelled = new Set(lines.flatMap((l) => (l.cancels_line_id ? [l.cancels_line_id] : [])));

  const place = new Map<string, string>();
  for (const f of floors)
    for (const r of f.rooms)
      for (const b of r.beds)
        if (b.tenancyId) place.set(b.tenancyId, `Room ${r.name} · ${b.label}`);

  const people = new Map(
    tenancies.data!.map((t) => [
      t.id,
      { name: t.tenants?.full_name ?? '', phone: t.tenants?.phone ?? '' },
    ]),
  );
  const toPayment = (p: NonNullable<typeof payments.data>[number]): RentPayment => ({
    id: p.id,
    tenancyId: p.tenancy_id,
    tenantName: people.get(p.tenancy_id)?.name ?? '',
    place: place.get(p.tenancy_id) ?? 'Moved out',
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
  });
  const allPayments = payments.data!.map(toPayment);

  const from = startOfMonth(today);
  const to = endOfMonth(today);
  let collected = 0;
  for (const p of allPayments)
    // Money taken from a deposit at move-out was collected when the deposit was paid.
    if (p.status === 'confirmed' && p.method !== 'deposit' && p.paidOn >= from && p.paidOn <= to)
      collected += p.amount;

  let totalDue = 0;
  let overdue = 0;
  const tenants: RentTenant[] = balances.data!.map((b) => {
    const due = (b.due ?? 0) as Paise;
    totalDue += due;
    const oldestDue = b.oldest_due ? localDate(b.oldest_due) : null;
    if (oldestDue && oldestDue < today) {
      overdue += bills
        .data!.filter((x) => x.tenancy_id === b.tenancy_id && x.due_date < today)
        .reduce((s, x) => s + (x.outstanding ?? 0), 0);
    }
    const person = people.get(b.tenancy_id!);
    return {
      tenancyId: b.tenancy_id!,
      name: person?.name ?? '',
      phone: person?.phone ?? '',
      place: place.get(b.tenancy_id!) ?? 'Moved out',
      due,
      advance: (b.advance ?? 0) as Paise,
      oldestDue,
      bills: bills
        .data!.filter((x) => x.tenancy_id === b.tenancy_id)
        .map((x) => ({
          id: x.id!,
          kind: x.kind!,
          periodFrom: x.period_from ? localDate(x.period_from) : null,
          periodTo: x.period_to ? localDate(x.period_to) : null,
          dueDate: localDate(x.due_date!),
          total: (x.total ?? 0) as Paise,
          paid: (x.paid_amount ?? 0) as Paise,
          outstanding: (x.outstanding ?? 0) as Paise,
          lines: lines
            .filter((l) => l.invoice_id === x.id)
            .map((l) => ({
              id: l.id,
              kind: l.kind,
              description: l.description,
              amount: l.amount as Paise,
              cancelled: cancelled.has(l.id),
            })),
        })),
      payments: allPayments.filter((p) => p.tenancyId === b.tenancy_id),
    };
  });
  tenants.sort((a, b) => b.due - a.due || a.place.localeCompare(b.place));

  const held = new Map<string, { count: number; amount: number }>();
  for (const p of payments.data!) {
    if (p.status !== 'pending' || p.method !== 'cash' || p.recorded_role !== 'warden') continue;
    const h = held.get(p.recorded_by ?? '') ?? { count: 0, amount: 0 };
    held.set(p.recorded_by ?? '', { count: h.count + 1, amount: h.amount + p.amount });
  }
  const wardenIds = [...held.keys()].filter(Boolean);
  const { data: wardens, error: wErr } = wardenIds.length
    ? await supabase.from('profiles').select('id, full_name').in('id', wardenIds)
    : { data: [], error: null };
  if (wErr) throw wErr;

  return {
    cashWithWardens: [...held]
      .map(([id, h]) => ({
        id,
        name: wardens.find((w) => w.id === id)?.full_name?.split(/\s+/)[0] ?? 'Warden',
        count: h.count,
        amount: h.amount as Paise,
      }))
      .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
    collectedThisMonth: collected as Paise,
    totalDue: totalDue as Paise,
    overdue: overdue as Paise,
    pending: allPayments.filter((p) => p.status === 'pending'),
    tenants,
  };
}
