import { z } from 'zod';
import { alertMessage } from './alerts';
import type { WaDb } from './db';
import type { SendResult, WaSender } from './send';

const SEND_TIMEOUT_MS = 5000;
const BATCH = 20;
const MAX_ROUNDS = 5;

const claimed = z.array(
  z.object({ id: z.string(), to: z.string(), template: z.string(), params: z.unknown() }),
);

export interface DispatchDeps {
  db: WaDb;
  sender: WaSender;
  key: string;
  wait?: (ms: number) => Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sends the alerts waiting in the outbox. The database hands each one out once, re-checks access
 * and limits the tries. Logs outcome codes only, never numbers or text. Returns how many were sent.
 */
export async function dispatchAlerts({
  db,
  sender,
  key,
  wait = sleep,
}: DispatchDeps): Promise<number> {
  let sent = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data, error } = await db.rpc('wa_claim_alerts', { p_key: key, p_limit: BATCH });
    if (error) {
      console.error(JSON.stringify({ msg: 'wa.claim_failed', code: error.code }));
      return sent;
    }
    const batch = claimed.parse(data);
    if (batch.length === 0) return sent;

    let again = false;
    for (const alert of batch) {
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
        } catch {
          result = { ok: false, id: null, error: 'network', retry: true };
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
      if (result.ok) sent++;
      else console.error(JSON.stringify({ msg: 'wa.alert_failed', code: result.error }));
      if (saved.data === 'queued') again = true;
    }
    if (again) await wait(2000 * (round + 1));
    else if (batch.length < BATCH) return sent;
  }
  return sent;
}
