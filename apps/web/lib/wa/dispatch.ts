import { z } from 'zod';
import { alertMessage } from './alerts';
import type { WaDb } from './db';
import { alertEmail, type EmailSender } from './email';
import { networkFailure, SEND_TIMEOUT_MS, type SendResult, type WaSender } from './send';

const BATCH = 10;
/** Mailboxes allow few connections at once. */
const EMAIL_BATCH = 5;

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

const claimedEmails = z.array(
  z.object({ id: z.string(), to: z.string(), pg: z.string(), code: z.string() }),
);

export interface DispatchDeps {
  db: WaDb;
  sender: WaSender;
  key: string;
  /** Null until the mailbox is set up. */
  email: EmailSender | null;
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
  email,
  until = Date.now() + 25_000,
}: DispatchDeps): Promise<number> {
  let sent = 0;
  while (Date.now() < until) {
    const { data, error } = await db.rpc('wa_claim_alerts', {
      ...{ p_key: key, p_limit: BATCH },
      p_email: email !== null,
    });
    if (error) {
      console.error(JSON.stringify({ msg: 'wa.claim_failed', code: error.code }));
      return sent;
    }
    const batch = claimed.parse(data);
    const results = await Promise.all(
      batch.map((alert) => sendOne(alert, { db, sender, key, email })),
    );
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

/**
 * Emails for messages WhatsApp couldn't deliver (or has no place for today). The database marks each
 * before it goes, so it can't go twice, and keeps the hours and the daily number.
 */
export async function dispatchEmails({
  db,
  email,
  key,
  site,
  until = Date.now() + 25_000,
}: Omit<DispatchDeps, 'sender'> & { site: string }): Promise<void> {
  if (!email) return;
  while (Date.now() < until) {
    const { data, error } = await db.rpc('wa_claim_emails', { p_key: key, p_limit: EMAIL_BATCH });
    if (error) {
      console.error(JSON.stringify({ msg: 'wa.claim_failed', code: error.code }));
      return;
    }
    const batch = claimedEmails.parse(data);
    await Promise.all(
      batch.map(async (m) => {
        const { subject, text } = alertEmail(m.pg, m.code, site);
        const result = await email.send(m.to, subject, text);
        if (result) console.error(JSON.stringify({ msg: 'wa.email_failed', code: result }));
        const saved = await db.rpc('wa_email_result', { p_key: key, p_id: m.id, p_error: result });
        if (saved.error)
          console.error(JSON.stringify({ msg: 'wa.email_result_failed', code: saved.error.code }));
      }),
    );
    if (batch.length < EMAIL_BATCH) return;
  }
}
