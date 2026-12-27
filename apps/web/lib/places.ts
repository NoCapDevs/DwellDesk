import { formatDate, localDate } from '@dwelldesk/core';
import { everyRow } from '@/lib/long-lists';
import type { Supabase } from '@/lib/supabase/server';

/** Name and place by stay, for everyone who is in a bed or has booked one. */
export type Places = Map<string, { name: string; place: string }>;

export interface InBed {
  tenancy_id: string | null;
  name: string | null;
  room: string | null;
  bed: string | null;
  /** Null: they are in it now. */
  joining_on: string | null;
}

/** The bed they are in today, else the first one they booked and the day they join. */
export function placesOf(rows: readonly InBed[]): Places {
  const places: Places = new Map();
  const nowFirst = [...rows].sort((a, b) => (a.joining_on ?? '').localeCompare(b.joining_on ?? ''));
  for (const r of nowFirst) {
    if (!r.tenancy_id || places.has(r.tenancy_id)) continue;
    const place = `Room ${r.room} · ${r.bed}`;
    places.set(r.tenancy_id, {
      name: r.name ?? '',
      place: r.joining_on ? `${place}, joining ${formatDate(localDate(r.joining_on))}` : place,
    });
  }
  return places;
}

export async function loadPlaces(supabase: Supabase, propertyId: string): Promise<Places> {
  return placesOf(
    await everyRow(() =>
      supabase
        .from('bed_people')
        .select('id, tenancy_id, name, room, bed, joining_on')
        .eq('property_id', propertyId),
    ),
  );
}
