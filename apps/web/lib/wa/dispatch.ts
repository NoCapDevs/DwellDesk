import { z } from 'zod';
import { alertMessage } from './alerts';
import type { WaDb } from './db';
import { networkFailure, SEND_TIMEOUT_MS, type SendResult, type WaSender } from './send';

const BATCH = 10;

const claimed = z.array(
  z.object({
    id: z.string(),
    attempt: z.number(),
    to: z.string(),
    template: z.string(),
    params: z.unknown(),
    about: z.string(),
    pg_id: z.string(),
    code: z.string().nullable(),
  }),
);

export interface DispatchDeps {
  db: WaDb;
  sender: WaSender;
  key: string;
  /** Start nothing new after this time. */
  until?: number;
}

/**
 * Sends the alerts that are due. The database keeps the sending hours and the order, drops what
 * has been dealt with, and tries each alert until it is delivered: no alert is missed. Logs outcome
 * codes only, never numbers or text. Returns how many were sent.
 */
export async function dispatchAlerts({
  db,
  sender,
  key,
  until = Date.now() + 25_000,
}: DispatchDeps): Promise<number> {
  let sent = 0;
  while (Date.now() < until) {
    const { data, error } = await db.rpc('wa_claim_alerts', { p_key: key, p_limit: BATCH });
    if (error) {
      console.error(JSON.stringify({ msg: 'wa.claim_failed', code: error.code }));
      return sent;
    }
    const batch = claimed.parse(data);
    const results = await Promise.all(batch.map((alert) => sendOne(alert, { db, sender, key })));
    sent += results.filter(Boolean).length;
    if (batch.length < BATCH) return sent;
  }
  return sent;
}

async function sendOne(
  alert: z.infer<typeof claimed>[number],
  { db, sender, key }: DispatchDeps,
): Promise<boolean> {
  const message = alertMessage(alert);
  let result: SendResult;
  if (!message) {
    result = { ok: false, id: null, error: 'bad_params' };
  } else {
    try {
      result = await sender.sendTemplate(
        alert.to,
        message,
        alert.id,
        AbortSignal.timeout(SEND_TIMEOUT_MS),
      );
    } catch (error) {
      result = networkFailure(error);
    }
  }
  const saved = await db.rpc('wa_alert_result', {
    p_key: key,
    p_id: alert.id,
    p_attempt: alert.attempt,
    p_result: result.ok ? 'sent' : result.unsure ? 'unclear' : result.retry ? 'retry' : 'stuck',
    p_wa_message_id: result.id ?? '',
    p_error: result.error ?? '',
  });
  if (saved.error)
    console.error(JSON.stringify({ msg: 'wa.alert_result_failed', code: saved.error.code }));
  if (!result.ok) console.error(JSON.stringify({ msg: 'wa.alert_failed', code: result.error }));
  return result.ok;
}
