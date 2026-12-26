/** What the database decided about an inbound message (`wa_inbound`). */
export type InboundResult =
  | { result: 'duplicate' }
  | { result: 'linked'; pg_name: string; role: 'owner' | 'warden' }
  | { result: 'link_failed' | 'link_limited' | 'number_taken' | 'slot_taken' | 'unknown' }
  | {
      result: 'known';
      identity_id: string;
      role: 'owner' | 'warden';
      property_id: string;
      pg_name: string;
    }
  | { result: 'paused'; pg_name: string };

/** STOP or START, typed on its own, turns this number's alerts off or on. */
export function alertsWord(body: string | null): 'stop' | 'start' | null {
  const w = (body ?? '').trim().toLowerCase();
  return w === 'stop' || w === 'start' ? w : null;
}
export const alertsReply = (on: boolean): string =>
  on
    ? 'Alerts are on. Send STOP to turn them off.'
    : 'Alerts are off. Send START to turn them back on.';

/**
 * The reply for each outcome, or null for none. Week 1 has no assistant yet, so a linked
 * person gets a holding line pointing at the web app.
 */
export function replyFor(r: InboundResult, site: string): string | null {
  switch (r.result) {
    case 'duplicate':
      return null;
    case 'linked':
      return `Linked to DwellDesk for ${r.pg_name}. You’ll get alerts here when something needs you. Send STOP to turn them off. Everything else is on the web: ${site}`;
    case 'link_failed':
      return 'That code didn’t work. Make a new one on the WhatsApp page in DwellDesk; codes last 10 minutes.';
    case 'link_limited':
      return 'Too many codes tried from this number. Wait an hour, then make a new code in DwellDesk.';
    case 'number_taken':
      return 'This number is already linked to someone in DwellDesk. Unlink it there first.';
    case 'slot_taken':
      return 'Someone else in your role is already linked for this PG. Ask the owner to unlink them in DwellDesk.';
    case 'known':
      return `Connected to DwellDesk for ${r.pg_name}. Answers on WhatsApp start soon; until then, use DwellDesk on the web: ${site}`;
    case 'paused':
      return `DwellDesk on WhatsApp is paused for ${r.pg_name}. Please use DwellDesk on the web: ${site}`;
    case 'unknown':
      return `This number is for DwellDesk owners and wardens. Residents: open your page at ${site}/me or call your warden.`;
  }
}
