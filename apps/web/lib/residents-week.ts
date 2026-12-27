import { formatPhone } from '@dwelldesk/core';
import type { Supabase } from '@/lib/supabase/server';

const shown = (p: string | null) => {
  if (!p) return '';
  try {
    return formatPhone(p);
  } catch {
    return p;
  }
};

/** Staff view of the existing residents' week (roadmap 1.6). RLS limits it to the PG's staff. */
export interface WeekBed {
  id: string;
  room: string;
  label: string;
  /** beds in the room: picks the standard rent */
  size: number;
}
export interface WeekClaim {
  id: string;
  bedId: string;
  status: 'waiting' | 'confirmed';
  source: 'resident' | 'staff';
  name: string;
  phone: string;
  work: string | null;
  homeTown: string | null;
  family: string | null;
  rent: number | null;
  deposit: number | null;
  paid: boolean | null;
  createdAt: string;
  /** Owner only: the ID photo, if it arrived. */
  idDocId: string | null;
  idType: string | null;
}
export interface ResidentsWeek {
  token: string;
  closesAt: string;
  locked: boolean;
  emptyBedIds: string[];
  beds: WeekBed[];
  claims: WeekClaim[];
  /** rupees per bed, by room size */
  standardRent: Record<number, number>;
  depositMonths: number;
}

export async function loadResidentsWeek(
  supabase: Supabase,
  propertyId: string,
): Promise<ResidentsWeek | null> {
  const { data: link } = await supabase
    .from('residents_links')
    .select('closes_at, locked_at, empty_bed_ids')
    .eq('property_id', propertyId)
    .maybeSingle()
    .throwOnError();
  if (!link) return null;

  const [token, months, { data: floors }, { data: claims }, { data: rents }, { data: docs }] =
    await Promise.all([
      supabase.rpc('residents_link_token', { p_property_id: propertyId }),
      supabase.rpc('residents_week_deposit_months', { p_property_id: propertyId }),
      supabase
        .from('floors')
        .select('sort, rooms(name, sort, beds(id, label))')
        .eq('property_id', propertyId)
        .order('sort')
        .throwOnError(),
      supabase
        .from('resident_claims')
        .select(
          'id, bed_id, status, source, full_name, phone, work, home_town, family_name, family_relation, family_phone, monthly_rent, deposit_held, paid_this_month, created_at',
        )
        .eq('property_id', propertyId)
        .in('status', ['waiting', 'confirmed'])
        .order('created_at')
        .throwOnError(),
      supabase
        .from('standard_rents')
        .select('beds_per_room, rent')
        .eq('property_id', propertyId)
        .throwOnError(),
      // Wardens get no rows here (RLS: ID documents are owner-only).
      supabase
        .from('id_documents')
        .select('id, claim_id, doc_type, status, resident_claims!inner(property_id)')
        .eq('resident_claims.property_id', propertyId)
        .in('status', ['uploaded', 'accepted'])
        .throwOnError(),
    ]);
  if (token.error) throw token.error;

  const beds: WeekBed[] = floors.flatMap((f) =>
    [...f.rooms]
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
      .flatMap((r) =>
        [...r.beds]
          .sort((a, b) => a.label.localeCompare(b.label))
          .map((b) => ({ id: b.id, room: r.name, label: b.label, size: r.beds.length })),
      ),
  );
  return {
    token: token.data,
    closesAt: link.closes_at,
    locked: link.locked_at !== null,
    emptyBedIds: link.empty_bed_ids,
    beds,
    claims: claims.map((c) => {
      const doc = docs.find((d) => d.claim_id === c.id);
      return {
        id: c.id,
        bedId: c.bed_id,
        status: c.status as 'waiting' | 'confirmed',
        source: c.source as 'resident' | 'staff',
        name: c.full_name,
        phone: c.phone,
        work: c.work,
        homeTown: c.home_town,
        family: c.family_name
          ? `${c.family_relation ?? 'Family'} · ${c.family_name} · ${shown(c.family_phone)}`
          : null,
        rent: c.monthly_rent === null ? null : c.monthly_rent / 100,
        deposit: c.deposit_held === null ? null : c.deposit_held / 100,
        paid: c.paid_this_month,
        createdAt: c.created_at,
        idDocId: doc?.id ?? null,
        idType: doc?.doc_type ?? null,
      };
    }),
    standardRent: Object.fromEntries(rents.map((r) => [r.beds_per_room, r.rent / 100])),
    depositMonths: months.data ?? 0,
  };
}

/** Bed states during the week (V4 prototype "joinState"). */
export function weekStats(week: ResidentsWeek) {
  const byBed = new Map(week.claims.map((c) => [c.bedId, c]));
  let confirmed = 0;
  let waiting = 0;
  let empty = 0;
  for (const b of week.beds) {
    const c = byBed.get(b.id);
    if (c?.status === 'confirmed') confirmed++;
    else if (c) waiting++;
    else if (week.emptyBedIds.includes(b.id)) empty++;
  }
  return {
    total: week.beds.length,
    confirmed,
    waiting,
    empty,
    notFilled: week.beds.length - confirmed - waiting - empty,
  };
}
