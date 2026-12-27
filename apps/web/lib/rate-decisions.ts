import { localDate, type LocalDate } from '@dwelldesk/core';
import { firstNames } from '@/lib/wa/via';
import { whenIn } from '@/lib/when';
import type { Supabase } from '@/lib/supabase/server';

/**
 * People who joined through a link and aren't approved yet: waiting, or flagged and still
 * approvable. RLS: owner only.
 */
export interface RateDecision {
  id: string;
  tenancyId: string;
  flagged: boolean;
  name: string;
  bed: string;
  joinDate: LocalDate;
  /** rupees */
  offered: number;
  standard: number | null;
  /** Who made the joining link; null when it was this owner. */
  askedBy: string | null;
}

export async function loadRateDecisions(
  supabase: Supabase,
  propertyId: string,
  me: string,
): Promise<RateDecision[]> {
  const { data } = await supabase
    .from('rate_decisions')
    .select(
      'id, tenancy_id, status, offered_rent, standard_rent, asked_by, tenancies!inner(status, join_date, tenants(full_name), bed_assignments(beds(label, rooms(name))))',
    )
    .eq('property_id', propertyId)
    .neq('status', 'approved')
    .neq('tenancies.status', 'cancelled')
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
      tenancyId: d.tenancy_id,
      flagged: d.status === 'flagged',
      name: d.tenancies?.tenants?.full_name ?? 'New resident',
      bed: bed ? `${bed.rooms?.name ?? ''}-${bed.label}` : '',
      joinDate: localDate(d.tenancies?.join_date ?? '1970-01-01'),
      offered: d.offered_rent / 100,
      standard: d.standard_rent === null ? null : d.standard_rent / 100,
      askedBy:
        d.asked_by === me
          ? null
          : people?.find((p) => p.id === d.asked_by)?.full_name?.split(' ')[0] || 'Your warden',
    };
  });
}

/** "Approved by Meera via WhatsApp, 26 Dec, 10:42 am"; null for people who never needed it. */
export async function loadApprovalLine(
  supabase: Supabase,
  tenancyId: string,
): Promise<{ waiting: boolean; text: string } | null> {
  const { data: d } = await supabase
    .from('rate_decisions')
    .select('id, status, decided_by, decided_at')
    .eq('tenancy_id', tenancyId)
    .maybeSingle()
    .throwOnError();
  if (!d) return null;
  if (!d.decided_at) return { waiting: true, text: 'Waiting for your approval' };
  const [names, { data: log }] = await Promise.all([
    firstNames(supabase, [d.decided_by]),
    supabase
      .from('audit_log')
      .select('channel')
      .eq('entity_id', d.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .throwOnError(),
  ]);
  const by = d.decided_by ? names.get(d.decided_by) : undefined;
  return {
    waiting: d.status !== 'approved',
    text: `${d.status === 'approved' ? 'Approved' : 'Flagged'}${by ? ` by ${by}` : ''}${log[0]?.channel === 'whatsapp' ? ' via WhatsApp' : ''}, ${whenIn(d.decided_at)}`,
  };
}
