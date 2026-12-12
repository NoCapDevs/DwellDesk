import { localDate, todayInKolkata, type LocalDate } from '@dwelldesk/core';
import { loadFloors } from '@/components/RoomList';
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
  /** Owner only; wardens never get rent. */
  rent: CurrentRent | null;
}

const asDate = (v: string | null): LocalDate | null => (v ? localDate(v) : null);

export function businessToday(): LocalDate {
  return todayInKolkata(new Date());
}

/** Floors → rooms → beds with derived status (RLS limits wardens to their buildings). */
export async function loadBoard(supabase: Supabase, propertyId: string): Promise<BoardFloor[]> {
  const [floors, { data: statuses, error }] = await Promise.all([
    loadFloors(supabase, propertyId),
    supabase
      .from('bed_status')
      .select(
        'bed_id, status, tenancy_id, tenant_name, join_date, in_bed_since, leaving_on, next_tenancy_id, next_tenant_name, joining_on',
      )
      .eq('property_id', propertyId),
  ]);
  if (error) throw error;
  const byBed = new Map(statuses.map((s) => [s.bed_id, s]));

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
  if (ids.length === 0) return {};
  const [{ data: tenancies, error: tErr }, terms] = await Promise.all([
    supabase.from('tenancies').select('id, tenants(phone)').in('id', ids),
    withRent
      ? supabase
          .from('tenancy_terms')
          .select('tenancy_id, effective_from, monthly_rent, add_ons')
          .in('tenancy_id', ids)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (tErr) throw tErr;
  if (terms.error) throw terms.error;

  const out: Record<string, TenantDetail> = {};
  for (const t of tenancies) {
    out[t.id] = {
      phone: t.tenants?.phone ?? '',
      rent: withRent
        ? currentRent(
            terms.data.filter((x) => x.tenancy_id === t.id),
            today,
          )
        : null,
    };
  }
  return out;
}
