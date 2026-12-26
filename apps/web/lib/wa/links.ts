import { cookies } from 'next/headers';
import { LATER_COOKIE } from './later';
import type { Supabase } from '@/lib/supabase/server';

export interface LinkCode {
  code: string;
  expiresAt: string;
  /** Counted by the server: the phone's own clock may be wrong. */
  msLeft: number;
}
export interface WaWarden {
  user_id: string;
  name: string;
  /** The one warden who can use WhatsApp for this PG. */
  chosen: boolean;
  /** Last 3 digits, for the chosen warden once they connect. */
  number_end: string | null;
}
export interface WaLinks {
  enabled: boolean;
  /** Automatic messages are on for this PG. */
  messages: boolean;
  role: 'owner' | 'warden';
  /** Owners always; a warden only once the owner has chosen them. */
  allowed: boolean;
  /** This person's phone: one for all their PGs. */
  mine: {
    /** Last 3 digits only. */
    number_end: string;
    /** False after the person sent STOP. */
    alerts_on: boolean;
  } | null;
  /** Owner only: this PG's wardens. */
  wardens: WaWarden[];
}

/** What the WhatsApp page shows for this PG (`my_wa_links`). */
export async function loadWaLinks(supabase: Supabase, propertyId: string): Promise<WaLinks> {
  const { data, error } = await supabase.rpc('my_wa_links', { p_property_id: propertyId });
  if (error) throw new Error(`my_wa_links: ${error.code}`);
  return data as unknown as WaLinks;
}

/** Should the home page ask this person to connect their phone? Not for 7 days after "Not now". */
export async function askToConnect(supabase: Supabase, propertyId: string): Promise<boolean> {
  if ((await cookies()).has(LATER_COOKIE)) return false;
  const { data, error } = await supabase.rpc('wa_link_status', { p_property_id: propertyId });
  if (error) {
    // Only a suggestion: don't break the home page over it.
    console.error(JSON.stringify({ msg: 'wa.link_status_failed', code: error.code }));
    return false;
  }
  return (data as { ask: boolean }).ask;
}

/** The DwellDesk number people message, from WA_BUSINESS_NUMBER (country code first, no +). */
export function businessNumber(): string | null {
  const n = (process.env.WA_BUSINESS_NUMBER ?? '').replace(/\D/g, '');
  return /^[1-9][0-9]{7,14}$/.test(n) ? n : null;
}
