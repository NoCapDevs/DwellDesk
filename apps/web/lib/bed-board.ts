import { localDate, todayInKolkata, type LocalDate, type Paise } from '@dwelldesk/core';
import { loadFloors } from '@/components/RoomList';
import { inParts } from '@/lib/long-lists';
import type { Supabase } from '@/lib/supabase/server';
import {
  currentRent,
  type BedStatus,
  type BoardBed,
  type BoardFloor,
  type CurrentRent,
} from './bed-board-model';

export interface TenantDetail {
  phone: string;
  /** Owner only: the monthly rent. */
  rent: CurrentRent | null;
  /** What they owe now, for the warden's board (the owner has the Rent page). */
  owes?: Paise;
}

const asDate = (v: string | null): LocalDate | null => (v ? localDate(v) : null);

export function businessToday(): LocalDate {
  return todayInKolkata(new Date());
}

/** Floors → rooms → beds with derived status (RLS limits wardens to their buildings). */
export async function loadBoard(supabase: Supabase, propertyId: string): Promise<BoardFloor[]> {
  const [floors, { data: statuses, error }, { data: held }] = await Promise.all([
    loadFloors(supabase, propertyId),
    supabase
      .from('bed_status')
      .select(
        'bed_id, status, tenancy_id, tenant_name, join_date, in_bed_since, leaving_on, next_tenancy_id, next_tenant_name, joining_on',
      )
      .eq('property_id', propertyId),
    // Open joining links hold their bed for 48 hours (1.7).
    supabase
      .from('invites')
      .select('bed_id, expires_at')
      .eq('property_id', propertyId)
      .is('used_at', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString()),
  ]);
  if (error) throw error;
  const byBed = new Map(statuses.map((s) => [s.bed_id, s]));
  const heldUntil = new Map((held ?? []).map((h) => [h.bed_id, h.expires_at]));

  return floors.map((f) => ({
    id: f.id,
    name: f.name,
    rooms: f.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      beds: r.beds.map((b): BoardBed => {
        const s = byBed.get(b.id);
        return {
          id: b.id,
          label: b.label,
          status: (s?.status ?? (b.blocked ? 'blocked' : 'vacant')) as BedStatus,
          tenancyId: s?.tenancy_id ?? null,
          tenantName: s?.tenant_name ?? null,
          joinDate: asDate(s?.join_date ?? null),
          inBedSince: asDate(s?.in_bed_since ?? null),
          leavingOn: asDate(s?.leaving_on ?? null),
          nextTenancyId: s?.next_tenancy_id ?? null,
          nextTenantName: s?.next_tenant_name ?? null,
          joiningOn: asDate(s?.joining_on ?? null),
          heldUntil: heldUntil.get(b.id) ?? null,
        };
      }),
    })),
  }));
}

/** Phone (and, for owners, rent) of everyone currently in a bed. */
export async function loadTenantDetails(
  supabase: Supabase,
  floors: BoardFloor[],
  withRent: boolean,
  today: LocalDate,
): Promise<Record<string, TenantDetail>> {
  const ids = floors.flatMap((f) =>
    f.rooms.flatMap((r) => r.beds.flatMap((b) => (b.tenancyId ? [b.tenancyId] : []))),
  );
  const [tenancies, terms] = await Promise.all([
    inParts(ids, (part) => supabase.from('tenancies').select('id, tenants(phone)').in('id', part)),
    inParts(withRent ? ids : [], (part) =>
      supabase
        .from('tenancy_terms')
        .select('tenancy_id, effective_from, monthly_rent, add_ons')
        .in('tenancy_id', part),
    ),
  ]);

  const out: Record<string, TenantDetail> = {};
  for (const t of tenancies) {
    out[t.id] = {
      phone: t.tenants?.phone ?? '',
      rent: withRent
        ? currentRent(
            terms.filter((x) => x.tenancy_id === t.id),
            today,
          )
        : null,
    };
  }
  return out;
}

/** What a joining link is prefilled with (1.7): standard rent by room size, deposit rule, amenities. */
export interface LinkInfo {
  /** rupees per bed, by beds in the room */
  standardRent: Record<number, number>;
  depositMonths: number;
  amenities: Record<string, string[]>;
  isOwner: boolean;
  /** Making the link for an enquiry (1.9): prefill and attach it. */
  enquiry?: { id: string; name: string; phone: string; beds: number | null } | null;
}

export async function loadLinkInfo(
  supabase: Supabase,
  propertyId: string,
  isOwner: boolean,
): Promise<LinkInfo> {
  const [{ data: rents, error: rErr }, { data: rooms, error: aErr }, months] = await Promise.all([
    supabase.from('standard_rents').select('beds_per_room, rent').eq('property_id', propertyId),
    // One row for each room, not one for each amenity.
    supabase
      .from('rooms')
      .select('id, room_amenities(amenity)')
      .eq('property_id', propertyId)
      .order('amenity', { referencedTable: 'room_amenities' }),
    supabase.rpc('residents_week_deposit_months', { p_property_id: propertyId }),
  ]);
  if (rErr) throw rErr;
  if (aErr) throw aErr;
  const amenities = Object.fromEntries(
    rooms.map((r) => [r.id, r.room_amenities.map((a) => a.amenity)]),
  );
  return {
    standardRent: Object.fromEntries(rents.map((r) => [r.beds_per_room, r.rent / 100])),
    depositMonths: months.data ?? 0,
    amenities,
    isOwner,
  };
}
