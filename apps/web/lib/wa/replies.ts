/** What the database decided about an inbound message (`wa_inbound`). */
export type InboundResult =
  | {
      result: 'linked';
      pg_name: string;
      role: 'owner' | 'warden';
      property_id: string;
      /** How many PGs they can choose from. */
      pgs: number;
    }
  | { result: 'link_failed' | 'link_limited' | 'number_taken' | 'unknown' }
  | {
      result: 'known';
      identity_id: string;
      role: 'owner' | 'warden';
      property_id: string;
      pg_name: string;
      pgs: number;
    }
  /** Several PGs and none chosen yet. */
  | { result: 'choose' }
  /** A button for a PG they aren't part of (any more). */
  | { result: 'stale' }
  | { result: 'paused'; pg_name: string }
  /** A resident who gets our messages: they wrote something, or tapped "Yes, fixed" or "Not fixed". */
  | { result: 'resident'; pg_name: string }
  | { result: 'resident_button'; pg_name: string };

/** STOP or START, typed on its own, turns this number's alerts off or on. */
export function alertsWord(body: string | null): 'stop' | 'start' | null {
  const w = (body ?? '').trim().toLowerCase();
  return w === 'stop' || w === 'start' ? w : null;
}
export const alertsReply = (on: boolean): string =>
  on
    ? 'Alerts are on. Send STOP to turn them off.'
    : 'Alerts are off. Send START to turn them back on.';

/** What a linked person can do is in understand.ts; this is everything else. */
export type OtherResult = Exclude<
  InboundResult,
  { result: 'linked' | 'known' | 'choose' | 'resident' | 'resident_button' }
>;

/** `wa_resident_tap`. */
export type ResidentTap = 'thanks' | 'reopened' | 'open' | 'too_late' | 'gone';

export const residentReply = (pg: string, page: string): string =>
  `This number only sends messages from ${pg}. For your rent, receipts and complaints, open your page: ${page}`;

export function residentTapReply(tap: ResidentTap, pg: string, page: string): string {
  switch (tap) {
    case 'thanks':
      return 'Thanks for telling us. Glad it’s working.';
    case 'reopened':
      return `Sorry about that. Your complaint is open again, and ${pg} has been told.`;
    case 'open':
      return `Your complaint is already open. ${pg} is working on it.`;
    case 'too_late':
      return `It was marked fixed more than 3 days ago. Please raise a new complaint on your page: ${page}`;
    case 'gone':
      return 'This button no longer works.';
  }
}

export const linkedText = (pg: string | null): string =>
  `Linked to DwellDesk${pg ? ` for ${pg}` : ''}. You’ll get alerts here when something needs you. Send STOP to turn them off.`;

export function replyFor(r: OtherResult, site: string): string {
  switch (r.result) {
    case 'link_failed':
      return 'That code didn’t work. Make a new one on the WhatsApp page in DwellDesk; codes last 10 minutes.';
    case 'link_limited':
      return 'Too many codes tried from this number. Wait an hour, then make a new code in DwellDesk.';
    case 'number_taken':
      return 'This number is already linked to someone in DwellDesk. Unlink it there first.';
    case 'stale':
      return 'This button no longer works. Type _menu_ to see what you can ask.';
    case 'paused':
      return `DwellDesk on WhatsApp is paused for ${r.pg_name}. Please use DwellDesk on the web: ${site}`;
    case 'unknown':
      return `This number is for DwellDesk owners and wardens. Residents: open your page at ${site}/me or call your warden.`;
  }
}
