import { diffDays, formatDate, localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import type { Supabase } from '@/lib/supabase/server';

export interface RentOwed {
  tenancyId: string;
  name: string;
  place: string;
  due: Paise;
  oldestDue: LocalDate | null;
}

/** What each resident owes, largest first. Wardens may see this, but never a total (rule 2). */
export async function loadRentOwed(supabase: Supabase, propertyId: string): Promise<RentOwed[]> {
  const { data, error } = await supabase.rpc('staff_rent_owed', { p_property_id: propertyId });
  if (error) throw error;
  return data.map((r) => ({
    tenancyId: r.tenancy_id,
    name: r.name,
    // The generated types don't know that these can be null.
    place: (r.room as string | null) ? `Room ${r.room} · ${r.bed}` : 'Moved out',
    due: r.due as Paise,
    oldestDue: (r.oldest_due as string | null) ? localDate(r.oldest_due) : null,
  }));
}

export function lateText(oldestDue: LocalDate | null, today: LocalDate): string | null {
  if (!oldestDue) return null;
  const days = diffDays(oldestDue, today);
  if (days <= 0) return `Due ${formatDate(oldestDue)}`;
  return days === 1 ? '1 day late' : `${days} days late`;
}
