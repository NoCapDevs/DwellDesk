import { z } from 'zod';
import { alertMessage } from './alerts';
import type { WaDb } from './db';
import { networkFailure, SEND_TIMEOUT_MS, type SendResult, type WaSender } from './send';

const BATCH = 10;

const claimed = z.array(
  z.object({ id: z.string(), to: z.string(), template: z.string(), params: z.unknown() }),
);

export interface DispatchDeps {
  db: WaDb;
  sender: WaSender;
  key: string;
  /** Start nothing new after this time. */
  until?: number;
}

/**
 * Sends the alerts that are due. The database hands each one out once, re-checks access and says
 * when a failed one is due again. Logs outcome codes only, never numbers or text. Returns how
 * many were sent.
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
  const message = alertMessage(alert.template, alert.params);
  let result: SendResult;
  if (!message) {
    result = { ok: false, id: null, error: 'bad_params' };
  } else {
    try {
      result = await sender.sendTemplate(
        alert.to,
        message.template,
        message.values,
        AbortSignal.timeout(SEND_TIMEOUT_MS),
      );
    } catch (error) {
      result = networkFailure(error);
    }
  }
  const saved = await db.rpc('wa_alert_result', {
    p_key: key,
    p_id: alert.id,
    p_wa_message_id: result.id ?? '',
    p_sent: result.ok,
    p_error: result.error ?? '',
    p_retry: result.retry ?? false,
  });
  if (saved.error)
    console.error(JSON.stringify({ msg: 'wa.alert_result_failed', code: saved.error.code }));
  if (!result.ok) console.error(JSON.stringify({ msg: 'wa.alert_failed', code: result.error }));
  return result.ok;
}
