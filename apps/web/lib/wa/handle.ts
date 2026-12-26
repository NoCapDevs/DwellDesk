import type { WaDb } from './db';
import type { InboundMessage } from './payload';
import { alertsReply, alertsWord, replyFor, type InboundResult } from './replies';
import type { WaSender } from './send';

export interface HandleDeps {
  db: WaDb;
  sender: WaSender;
  key: string;
  /** The web app's address, for "use DwellDesk on the web". */
  site: string;
}

export type HandleOutcome = 'db_error' | 'no_reply' | 'not_allowed' | 'sent' | 'send_failed';

const SEND_TIMEOUT_MS = 5000;

/**
 * One inbound message: record it (once), decide the reply, reserve it (the database checks the
 * 24-hour window), send, record the result.
 * Logs outcome codes only, never numbers or text.
 */
export async function handleInbound(m: InboundMessage, deps: HandleDeps): Promise<HandleOutcome> {
  const { db, sender, key } = deps;
  const inbound = await db.rpc('wa_inbound', {
    p_key: key,
    p_wa_id: m.from,
    p_message_id: m.id,
    p_kind: m.kind,
    p_body: m.body ?? '',
  });
  if (inbound.error) {
    console.error(JSON.stringify({ msg: 'wa.inbound_failed', code: inbound.error.code }));
    return 'db_error';
  }
  const outcome = inbound.data as InboundResult;
  let text = replyFor(outcome, deps.site);
  const word = outcome.result === 'known' && m.kind === 'text' ? alertsWord(m.body) : null;
  if (word) {
    const on = word === 'start';
    const set = await db.rpc('wa_set_alerts', { p_key: key, p_wa_id: m.from, p_on: on });
    if (set.error) {
      console.error(JSON.stringify({ msg: 'wa.set_alerts_failed', code: set.error.code }));
      return 'db_error';
    }
    text = alertsReply(on);
  }
  if (!text) return 'no_reply';

  const reserved = await db.rpc('wa_reserve_reply', { p_key: key, p_wa_id: m.from, p_body: text });
  if (reserved.error) {
    console.error(JSON.stringify({ msg: 'wa.reserve_failed', code: reserved.error.code }));
    return 'db_error';
  }
  const r = reserved.data as { ok: boolean; id?: string; reason?: string };
  if (!r.ok || !r.id) {
    console.warn(JSON.stringify({ msg: 'wa.reply_skipped', reason: r.reason }));
    return 'not_allowed';
  }

  let sent: { ok: boolean; id: string | null };
  try {
    sent = await sender.send(m.from, text, AbortSignal.timeout(SEND_TIMEOUT_MS));
  } catch {
    sent = { ok: false, id: null };
  }
  const result = await db.rpc('wa_reply_result', {
    p_key: key,
    p_id: r.id,
    p_wa_message_id: sent.id ?? '',
    p_sent: sent.ok,
  });
  if (result.error)
    console.error(JSON.stringify({ msg: 'wa.result_failed', code: result.error.code }));
  if (!sent.ok) console.error(JSON.stringify({ msg: 'wa.send_failed' }));
  return sent.ok ? 'sent' : 'send_failed';
}
