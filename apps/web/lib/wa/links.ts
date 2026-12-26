import type { Supabase } from '@/lib/supabase/server';

export interface WaLink {
  id: string;
  role: 'owner' | 'warden';
  mine: boolean;
  status: 'pending' | 'active';
  /** Last 3 digits only. */
  number_end: string | null;
  expires_at: string | null;
  linked_at: string | null;
  /** False after the person sent STOP. */
  alerts_on: boolean;
}
export interface WaLinks {
  enabled: boolean;
  role: 'owner' | 'warden';
  links: WaLink[];
}

/** What the WhatsApp page shows for this PG (`my_wa_links`). */
export async function loadWaLinks(supabase: Supabase, propertyId: string): Promise<WaLinks> {
  const { data, error } = await supabase.rpc('my_wa_links', { p_property_id: propertyId });
  if (error) throw new Error(`my_wa_links: ${error.code}`);
  return data as unknown as WaLinks;
}

/** The DwellDesk number people message, from WA_BUSINESS_NUMBER (country code first, no +). */
export function businessNumber(): string | null {
  const n = (process.env.WA_BUSINESS_NUMBER ?? '').replace(/\D/g, '');
  return /^[1-9][0-9]{7,14}$/.test(n) ? n : null;
}
