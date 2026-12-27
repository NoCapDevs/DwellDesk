import { inParts } from '@/lib/long-lists';
import type { Supabase } from '@/lib/supabase/server';

const AT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
export const whenIn = (at: string): string => AT.format(new Date(at));
const first = (name: string | null | undefined) => name?.trim().split(/\s+/)[0];

const DID = {
  'payment.recorded': 'Entered',
  'payment.confirmed': 'Approved',
  'payment.rejected': 'Sent back',
  'cash_handover.confirmed': 'Approved',
} as const;

/** First names by profile id. */
export async function firstNames(
  supabase: Supabase,
  ids: readonly (string | null)[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id) => id !== null))];
  if (wanted.length === 0) return new Map();
  const { data } = await supabase
    .from('profiles')
    .select('id, full_name')
    .in('id', wanted)
    .throwOnError();
  return new Map(data.flatMap((p) => (first(p.full_name) ? [[p.id, first(p.full_name)!]] : [])));
}

/**
 * What was done to these payments and handovers on WhatsApp, by their id: "Approved by Meera via
 * WhatsApp, 26 Dec, 10:42 am". The audit log is owner-only (RLS).
 */
export async function loadViaWhatsApp(
  supabase: Supabase,
  ids: readonly string[],
): Promise<Map<string, string[]>> {
  const log = await inParts(ids, (part) =>
    supabase
      .from('audit_log')
      .select('entity_id, action, actor_id, created_at')
      .in('entity_id', part)
      .eq('channel', 'whatsapp')
      .in('action', Object.keys(DID))
      .order('created_at'),
  );
  const names = await firstNames(
    supabase,
    log.map((l) => l.actor_id),
  );
  const out = new Map<string, string[]>();
  for (const l of log) {
    if (!l.entity_id) continue;
    const by = l.actor_id ? names.get(l.actor_id) : undefined;
    const line = `${DID[l.action as keyof typeof DID]}${by ? ` by ${by}` : ''} via WhatsApp, ${whenIn(l.created_at)}`;
    out.set(l.entity_id, [...(out.get(l.entity_id) ?? []), line]);
  }
  return out;
}
