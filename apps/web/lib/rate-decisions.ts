import { localDate, type LocalDate } from '@dwelldesk/core';
import type { Supabase } from '@/lib/supabase/server';

/** A warden's different rent waiting for the owner (roadmap 1.7). RLS: owner only. */
export interface RateDecision {
  id: string;
  name: string;
  bed: string;
  joinDate: LocalDate;
  /** rupees */
  offered: number;
  standard: number | null;
  askedBy: string;
}

export async function loadRateDecisions(
  supabase: Supabase,
  propertyId: string,
): Promise<RateDecision[]> {
  const { data } = await supabase
    .from('rate_decisions')
    .select(
      'id, offered_rent, standard_rent, asked_by, tenancies(join_date, tenants(full_name), bed_assignments(beds(label, rooms(name))))',
    )
    .eq('property_id', propertyId)
    .eq('status', 'waiting')
    .order('created_at')
    .throwOnError();
  const askers = [...new Set(data.map((d) => d.asked_by))];
  const { data: people } = askers.length
    ? await supabase.from('profiles').select('id, full_name').in('id', askers)
    : { data: [] };
  return data.map((d) => {
    const bed = d.tenancies?.bed_assignments[0]?.beds;
    return {
      id: d.id,
      name: d.tenancies?.tenants?.full_name ?? 'New resident',
      bed: bed ? `${bed.rooms?.name ?? ''}-${bed.label}` : '',
      joinDate: localDate(d.tenancies?.join_date ?? '1970-01-01'),
      offered: d.offered_rent / 100,
      standard: d.standard_rent === null ? null : d.standard_rent / 100,
      askedBy: people?.find((p) => p.id === d.asked_by)?.full_name?.split(' ')[0] || 'Your warden',
    };
  });
}
