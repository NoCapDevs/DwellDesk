import type { WaDb } from './db';
import type { InboundMessage } from './payload';
import { alertsReply, alertsWord, replyFor, type InboundResult } from './replies';
import { networkFailure, SEND_TIMEOUT_MS, type SendResult, type WaSender } from './send';

export interface HandleDeps {
  db: WaDb;
  sender: WaSender;
  key: string;
  /** The web app's address, for "use DwellDesk on the web". */
  site: string;
}

/** A message claimed from the queue (`wa_claim_inbound`). */
export interface QueuedMessage extends InboundMessage {
  attempt: number;
  /** What the database decided when it arrived. */
  outcome: InboundResult;
}

/** How it went. `retry`: worth another try later. */
export type HandleResult = { ok: true } | { ok: false; error: string; retry: boolean };

const DONE: HandleResult = { ok: true };
const dbFailed = (msg: string, code: string): HandleResult => {
  console.error(JSON.stringify({ msg, code }));
  return { ok: false, error: 'db', retry: true };
};

/**
 * One queued message: decide the reply, reserve it (one per message; the database checks the
 * 24-hour window), send, record the result. Safe to run again after a failure.
 * Logs outcome codes only, never numbers or text.
 */
export async function handleMessage(m: QueuedMessage, deps: HandleDeps): Promise<HandleResult> {
  const { db, sender, key } = deps;
  let text = replyFor(m.outcome, deps.site);
  const word = m.outcome.result === 'known' && m.kind === 'text' ? alertsWord(m.body) : null;
  if (word) {
    const on = word === 'start';
    const set = await db.rpc('wa_set_alerts', { p_key: key, p_wa_id: m.from, p_on: on });
    if (set.error) return dbFailed('wa.set_alerts_failed', set.error.code);
    text = alertsReply(on);
  }
  if (!text) return DONE;

  const reserved = await db.rpc('wa_reserve_reply', {
    p_key: key,
    p_message_id: m.id,
    p_body: text,
  });
  if (reserved.error) return dbFailed('wa.reserve_failed', reserved.error.code);
  const r = reserved.data as { ok: boolean; id?: string; reason?: string };
  if (!r.ok || !r.id) {
    console.warn(JSON.stringify({ msg: 'wa.reply_skipped', reason: r.reason }));
    return r.reason === 'unsure' ? { ok: false, error: 'unsure', retry: false } : DONE;
  }

  let sent: SendResult;
  try {
    sent = await sender.send(m.from, text, r.id, AbortSignal.timeout(SEND_TIMEOUT_MS));
  } catch (error) {
    sent = networkFailure(error);
  }
  if (!sent.ok) console.error(JSON.stringify({ msg: 'wa.send_failed', code: sent.error }));
  // Unclear whether it went out: the reply stays reserved, which stops a second one.
  if (sent.unsure) return { ok: false, error: 'unsure', retry: false };
  const saved = await db.rpc('wa_reply_result', {
    p_key: key,
    p_id: r.id,
    p_wa_message_id: sent.id ?? '',
    p_sent: sent.ok,
  });
  if (saved.error)
    console.error(JSON.stringify({ msg: 'wa.result_failed', code: saved.error.code }));
  return sent.ok ? DONE : { ok: false, error: sent.error ?? 'send', retry: sent.retry ?? false };
}
