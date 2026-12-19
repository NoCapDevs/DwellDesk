import { paiseToRupeesText, toCsv, type CsvCell, type Paise } from '@dwelldesk/core';
import { methodLabel } from '@/lib/payment-label';
import type { Supabase } from '@/lib/supabase/server';

/** Owner data export (1.19). Never any ID data. Spec: docs/specs/2026-12-15-privacy-operations. */
export const EXPORT_KINDS = ['tenants', 'bills', 'payments'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

type Assignment = {
  status: string;
  from_date: string;
  beds: { label: string; rooms: { name: string } | null } | null;
};
type TenancyRef = {
  tenants: { full_name: string } | null;
  bed_assignments: Assignment[];
};

const tenancyRef =
  'tenancies(tenants(full_name), bed_assignments(status, from_date, beds(label, rooms(name))))';

/** Room and bed of the latest (not cancelled) assignment. */
function place(assignments: Assignment[]): [string, string] {
  const a =
    assignments
      .filter((x) => x.status !== 'cancelled')
      .sort((x, y) => y.from_date.localeCompare(x.from_date))[0] ?? assignments[0];
  return [a?.beds?.rooms?.name ?? '', a?.beds?.label ?? ''];
}

const rupees = (p: number | null | undefined) => paiseToRupeesText((p ?? 0) as Paise);
const nationalPhone = (p: string) => p.replace(/^\+91/, '');

async function tenantsCsv(supabase: Supabase, propertyId: string): Promise<string> {
  const { data, error } = await supabase
    .from('tenancies')
    .select(
      'status, join_date, move_out_date, tenants(full_name, phone, email), bed_assignments(status, from_date, beds(label, rooms(name))), tenancy_terms(monthly_rent, effective_from), settlements(id)',
    )
    .eq('property_id', propertyId)
    .order('join_date');
  if (error) throw error;
  const rows = (
    data as unknown as {
      status: 'pending' | 'active' | 'cancelled';
      join_date: string;
      move_out_date: string | null;
      tenants: { full_name: string; phone: string; email: string | null } | null;
      bed_assignments: Assignment[];
      tenancy_terms: { monthly_rent: number; effective_from: string }[];
      settlements: { id: string }[];
    }[]
  ).map((t): CsvCell[] => {
    const [room, bed] = place(t.bed_assignments);
    const term = [...t.tenancy_terms].sort((a, b) =>
      b.effective_from.localeCompare(a.effective_from),
    )[0];
    const status =
      t.status === 'pending'
        ? 'Applied'
        : t.status === 'cancelled'
          ? 'Cancelled'
          : t.settlements.length > 0
            ? 'Left'
            : 'Staying';
    return [
      t.tenants?.full_name,
      t.tenants ? nationalPhone(t.tenants.phone) : '',
      t.tenants?.email,
      room,
      bed,
      status,
      t.join_date,
      t.move_out_date,
      term ? rupees(term.monthly_rent) : '',
    ];
  });
  return toCsv(
    ['Name', 'Mobile', 'Email', 'Room', 'Bed', 'Status', 'Joined', 'Leaving', 'Monthly rent'],
    rows,
  );
}

const BILL_KIND: Record<string, string> = {
  rent: 'Rent',
  deposit: 'Security deposit',
  opening: 'Earlier dues',
  one_off: 'Charge',
};

async function billsCsv(supabase: Supabase, propertyId: string): Promise<string> {
  const { data, error } = await supabase
    .from('invoice_balances')
    .select(
      `kind, period_from, period_to, due_date, total, paid_amount, outstanding, ${tenancyRef}`,
    )
    .eq('property_id', propertyId)
    .order('due_date');
  if (error) throw error;
  const rows = (
    data as unknown as {
      kind: string;
      period_from: string | null;
      period_to: string | null;
      due_date: string;
      total: number | null;
      paid_amount: number | null;
      outstanding: number | null;
      tenancies: TenancyRef | null;
    }[]
  ).map((b): CsvCell[] => {
    const [room, bed] = place(b.tenancies?.bed_assignments ?? []);
    return [
      b.tenancies?.tenants?.full_name,
      room,
      bed,
      BILL_KIND[b.kind] ?? b.kind,
      b.period_from,
      b.period_to,
      b.due_date,
      rupees(b.total),
      rupees(b.paid_amount),
      rupees(b.outstanding),
    ];
  });
  return toCsv(
    ['Resident', 'Room', 'Bed', 'What', 'From', 'To', 'Due', 'Amount', 'Paid', 'Still owed'],
    rows,
  );
}

const PAYMENT_STATUS: Record<string, string> = {
  pending: 'Waiting for OK',
  confirmed: 'Received',
  rejected: 'Not received',
};

async function paymentsCsv(supabase: Supabase, propertyId: string): Promise<string> {
  const { data, error } = await supabase
    .from('payments')
    .select(`paid_on, amount, method, upi_ref, status, recorded_role, ${tenancyRef}`)
    .eq('property_id', propertyId)
    .order('paid_on');
  if (error) throw error;
  const rows = (
    data as unknown as {
      paid_on: string;
      amount: number;
      method: 'upi' | 'cash' | 'deposit';
      upi_ref: string | null;
      status: string;
      recorded_role: string;
      tenancies: TenancyRef | null;
    }[]
  ).map((p): CsvCell[] => {
    const [room, bed] = place(p.tenancies?.bed_assignments ?? []);
    return [
      p.tenancies?.tenants?.full_name,
      room,
      bed,
      p.paid_on,
      rupees(p.amount),
      methodLabel(p.method),
      p.upi_ref,
      PAYMENT_STATUS[p.status] ?? p.status,
      p.recorded_role === 'warden' ? 'Warden' : p.recorded_role === 'tenant' ? 'Resident' : 'Owner',
    ];
  });
  return toCsv(
    [
      'Resident',
      'Room',
      'Bed',
      'Paid on',
      'Amount',
      'Method',
      'UPI reference',
      'Status',
      'Entered by',
    ],
    rows,
  );
}

export function buildExport(
  supabase: Supabase,
  propertyId: string,
  kind: ExportKind,
): Promise<string> {
  if (kind === 'tenants') return tenantsCsv(supabase, propertyId);
  if (kind === 'bills') return billsCsv(supabase, propertyId);
  return paymentsCsv(supabase, propertyId);
}

/** Who and why for each ID file due for deletion. */
export interface DueId {
  docId: string;
  name: string;
  reason: 'left' | 'cancelled' | 'replaced';
  leftOn: string | null;
}

export async function loadDueIds(supabase: Supabase, propertyId: string): Promise<DueId[]> {
  const { data, error } = await supabase.rpc('id_deletion_due', { p_property_id: propertyId });
  if (error) throw error;
  return (data ?? []).map((d) => ({
    docId: d.doc_id,
    name: d.tenant_name,
    reason: d.reason as DueId['reason'],
    leftOn: d.left_on,
  }));
}
