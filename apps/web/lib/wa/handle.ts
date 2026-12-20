import type { InboundMessage } from './payload';
import { replyFor, type InboundResult } from './replies';
import type { WaSender } from './send';

type RpcResult = { data: unknown; error: { code: string } | null };

/** The three key-checked database functions the webhook may call (anon key + WA_WEBHOOK_KEY). */
export interface WaDb {
  rpc(
    fn: 'wa_inbound',
    args: { p_key: string; p_wa_id: string; p_message_id: string; p_kind: string; p_body: string },
  ): PromiseLike<RpcResult>;
  rpc(
    fn: 'wa_reserve_reply',
    args: { p_key: string; p_wa_id: string; p_body: string },
  ): PromiseLike<RpcResult>;
  rpc(
    fn: 'wa_reply_result',
    args: { p_key: string; p_id: string; p_wa_message_id: string; p_sent: boolean },
  ): PromiseLike<RpcResult>;
}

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
 * One inbound message: record it (once), decide the reply, reserve a free reply (24-hour
 * window and monthly caps are checked in the database), send, record the result.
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
  const text = replyFor(inbound.data as InboundResult, deps.site);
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
