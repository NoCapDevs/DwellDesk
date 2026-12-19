import type { Supabase } from '@/lib/supabase/server';

/** Cash handover report (roadmap 1.13). Spec: docs/specs/2026-12-20-cash-handover/spec.md */
export interface HandoverRow {
  tenancyId: string;
  amount: number;
  status: 'pending' | 'confirmed' | 'rejected';
}
export interface Handover {
  id: string;
  handedOn: string;
  note: string | null;
  by: string;
  rows: HandoverRow[];
}

async function load(supabase: Supabase, propertyId: string, by?: string): Promise<Handover[]> {
  let q = supabase
    .from('cash_handovers')
    .select('id, handed_on, note, handed_by')
    .eq('property_id', propertyId)
    .order('created_at', { ascending: false })
    .limit(30);
  if (by) q = q.eq('handed_by', by);
  const { data: hs, error } = await q;
  if (error) throw error;
  if (hs.length === 0) return [];
  const [{ data: pays, error: pErr }, { data: people, error: nErr }] = await Promise.all([
    supabase
      .from('payments')
      .select('handover_id, tenancy_id, amount, status')
      .in(
        'handover_id',
        hs.map((h) => h.id),
      ),
    supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', [...new Set(hs.map((h) => h.handed_by))]),
  ]);
  if (pErr) throw pErr;
  if (nErr) throw nErr;
  const names = new Map(people.map((p) => [p.id, p.full_name?.split(/\s+/)[0] ?? 'Warden']));
  return hs.map((h) => ({
    id: h.id,
    handedOn: h.handed_on,
    note: h.note,
    by: names.get(h.handed_by) ?? 'Warden',
    rows: pays
      .filter((p) => p.handover_id === h.id)
      .map((p) => ({ tenancyId: p.tenancy_id, amount: p.amount, status: p.status })),
  }));
}

/** A warden's own handovers. */
export const loadMyHandovers = (supabase: Supabase, propertyId: string, userId: string) =>
  load(supabase, propertyId, userId);

/** Owner: handovers with payments still waiting for an OK. */
export async function loadWaitingHandovers(
  supabase: Supabase,
  propertyId: string,
): Promise<Handover[]> {
  return (await load(supabase, propertyId)).filter((h) =>
    h.rows.some((r) => r.status === 'pending'),
  );
}

/** Resident names for the handover rows (owner). */
export async function tenancyNames(
  supabase: Supabase,
  ids: string[],
): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const { data, error } = await supabase
    .from('tenancies')
    .select('id, tenants(full_name)')
    .in('id', ids);
  if (error) throw error;
  return Object.fromEntries(data.map((t) => [t.id, t.tenants?.full_name ?? 'Resident']));
}
