import { z } from 'zod';
import { paiseToRupeesText, toCsv, type CsvCell, type Paise } from '@dwelldesk/core';
import { everyRow } from '@/lib/long-lists';
import { methodLabel } from '@/lib/payment-label';
import type { Supabase } from '@/lib/supabase/server';

/**
 * Owner data export (1.19). Never any ID data. Spec: docs/specs/2026-12-15-privacy-operations.
 * Every row, however long the PG's history: docs/specs/2026-12-27-long-lists.
 */
export const EXPORT_KINDS = ['tenants', 'bills', 'payments'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

type Assignment = {
  status: string;
  from_date: string;
  beds: { label: string; rooms: { name: string } | null } | null;
};

/** Room and bed of the latest (not cancelled) assignment. */
function place(assignments: Assignment[]): [string, string] {
  const a =
    assignments
      .filter((x) => x.status !== 'cancelled')
      .sort((x, y) => y.from_date.localeCompare(x.from_date))[0] ?? assignments[0];
  return [a?.beds?.rooms?.name ?? '', a?.beds?.label ?? ''];
}

const rupees = (p: number | null | undefined) => paiseToRupeesText((p ?? 0) as Paise);
const AT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'short',
  timeStyle: 'short',
});
/** "2026-12-25 16:30", Indian time. */
const time = (at: string | null) => (at ? AT.format(new Date(at)) : '');
const nationalPhone = (p: string) => p.replace(/^\+91/, '');

/**
 * Name, room and bed of everyone who ever had a stay here, by stay. Read it after the bills or
 * payments, so that nobody on them is missing.
 */
async function whoAndWhere(
  supabase: Supabase,
  propertyId: string,
): Promise<(tenancyId: string) => [string | undefined, string, string]> {
  const stays = await everyRow(() =>
    supabase
      .from('tenancies')
      .select(
        'id, tenants(full_name), bed_assignments(status, from_date, beds(label, rooms(name)))',
      )
      .eq('property_id', propertyId),
  );
  const byId = new Map(stays.map((t) => [t.id, t]));
  return (id) => {
    const t = byId.get(id);
    return [t?.tenants?.full_name, ...place(t?.bed_assignments ?? [])];
  };
}

async function tenantsCsv(supabase: Supabase, propertyId: string): Promise<string> {
  const stays = await everyRow(() =>
    supabase
      .from('tenancies')
      .select(
        'id, status, join_date, move_out_date, tenants(full_name, phone, email), bed_assignments(status, from_date, beds(label, rooms(name))), tenancy_terms(monthly_rent, effective_from), settlements(id)',
      )
      .eq('property_id', propertyId),
  );
  // Oldest first; rows of the same day stay in the order they were added.
  stays.sort((a, b) => a.join_date.localeCompare(b.join_date));
  const rows = stays.map((t): CsvCell[] => {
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

const billsSchema = z.array(
  z.object({
    tenancy_id: z.string(),
    kind: z.string(),
    period_from: z.string().nullable(),
    period_to: z.string().nullable(),
    due_date: z.string(),
    total: z.number(),
    paid: z.number(),
    outstanding: z.number(),
  }),
);

/** One answer from the database: what is paid on a bill depends on that resident's other bills. */
async function billsCsv(supabase: Supabase, propertyId: string): Promise<string> {
  const { data, error } = await supabase.rpc('rent_bills', { p_property_id: propertyId });
  if (error) throw error;
  const who = await whoAndWhere(supabase, propertyId);
  const rows = billsSchema
    .parse(data)
    .map((b): CsvCell[] => [
      ...who(b.tenancy_id),
      BILL_KIND[b.kind] ?? b.kind,
      b.period_from,
      b.period_to,
      b.due_date,
      rupees(b.total),
      rupees(b.paid),
      rupees(b.outstanding),
    ]);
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
  const payments = await everyRow(() =>
    supabase
      .from('payments')
      .select('id, tenancy_id, paid_on, amount, method, status, recorded_role, sent_at, decided_at')
      .eq('property_id', propertyId),
  );
  const who = await whoAndWhere(supabase, propertyId);
  payments.sort((a, b) => a.paid_on.localeCompare(b.paid_on));
  const rows = payments.map((p): CsvCell[] => [
    ...who(p.tenancy_id),
    p.paid_on,
    rupees(p.amount),
    methodLabel(p.method),
    PAYMENT_STATUS[p.status] ?? p.status,
    p.recorded_role === 'warden' ? 'Warden' : p.recorded_role === 'tenant' ? 'Resident' : 'Owner',
    time(p.sent_at),
    p.status === 'confirmed' ? time(p.decided_at) : '',
  ]);
  return toCsv(
    [
      'Resident',
      'Room',
      'Bed',
      'Paid on',
      'Amount',
      'Method',
      'Status',
      'Entered by',
      'Sent',
      'Approved',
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

/** Who and why for an ID file due for deletion. */
export interface DueId {
  docId: string;
  name: string;
  reason: 'left' | 'cancelled' | 'replaced';
  leftOn: string | null;
}

/** The first 1,000 that are due, and how many there are in all. */
export async function loadDueIds(
  supabase: Supabase,
  propertyId: string,
): Promise<{ first: DueId[]; count: number }> {
  const { data, count, error } = await supabase.rpc(
    'id_deletion_due',
    { p_property_id: propertyId },
    { count: 'exact' },
  );
  if (error) throw error;
  return {
    first: data.map((d) => ({
      docId: d.doc_id,
      name: d.tenant_name,
      reason: d.reason as DueId['reason'],
      leftOn: d.left_on,
    })),
    count: count ?? data.length,
  };
}

/** How many payment screenshots are due with the ID photos. */
export async function loadDueScreenshots(supabase: Supabase, propertyId: string): Promise<number> {
  const { count, error } = await supabase
    .from('rent_proofs_due')
    .select('proof_id', { count: 'exact', head: true })
    .eq('property_id', propertyId);
  if (error) throw error;
  return count ?? 0;
}
