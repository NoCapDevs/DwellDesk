import { z } from 'zod';
import { alertMessage } from './alerts';
import { pause, record, type WaDb } from './db';
import { alertEmail, warningEmail, type EmailSender } from './email';
import { networkFailure, SEND_TIMEOUT_MS, type SendResult, type WaSender } from './send';

/** Each claim checks the front of the queue, so taking many is cheaper. */
const BATCH = 40;
/** Mailboxes allow few connections at once. */
const EMAIL_BATCH = 5;
/** Only one worker claims at a time; another gets null, and asks again after this. */
const BUSY_MS = 250;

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

const warnings = z.array(
  z.object({
    id: z.string(),
    kind: z.enum(['failures', 'waiting', 'typed', 'automatic', 'figures']),
    amount: z.number(),
    pg: z.string().nullable(),
    others: z.number(),
    to: z.array(z.string()),
  }),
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
 *
 * Only for the scheduler's worker. When everyone who wrote also set this off, a rent day held up the
 * replies (load test, task 13).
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
    if (data === null) {
      await pause(BUSY_MS);
      continue;
    }
    const batch = claimed.parse(data);
    const results = await Promise.all(
      batch.map((alert) => sendOne(alert, { db, sender, key, email })),
    );
    sent += results.filter(Boolean).length;
    // Not when it gets few: the database may have dropped the rest of what it looked at.
    if (batch.length === 0) return sent;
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
  const saved = await record(db, 'wa_alert_result', {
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
    if (data === null) {
      await pause(BUSY_MS);
      continue;
    }
    const batch = claimedEmails.parse(data);
    await Promise.all(
      batch.map(async (m) => {
        const { subject, text } = alertEmail(m.pg, m.code, site);
        const result = await email.send(m.to, subject, text);
        if (result) console.error(JSON.stringify({ msg: 'wa.email_failed', code: result }));
        const saved = await record(db, 'wa_email_result', {
          p_key: key,
          p_id: m.id,
          p_error: result,
        });
        if (saved.error)
          console.error(JSON.stringify({ msg: 'wa.email_result_failed', code: saved.error.code }));
      }),
    );
    if (batch.length < EMAIL_BATCH) return;
  }
}

/**
 * Tells every founder what the database noticed (`wa_watch`). Not marked as sent unless one may have
 * gone, so it is tried again for an hour.
 */
export async function dispatchWarnings({
  db,
  email,
  key,
  site,
}: Pick<DispatchDeps, 'db' | 'email' | 'key'> & { site: string }): Promise<void> {
  if (!email) return;
  const { data, error } = await db.rpc('wa_claim_warnings', { p_key: key });
  if (error) {
    console.error(JSON.stringify({ msg: 'wa.claim_failed', code: error.code }));
    return;
  }
  for (const w of warnings.parse(data)) {
    // Also in the log, for when there is no founder or mailbox to tell.
    console.error(JSON.stringify({ msg: 'wa.warning', kind: w.kind, amount: w.amount }));
    const { subject, text } = warningEmail(w, site);
    const results = await Promise.all(w.to.map((to) => email.send(to, subject, text)));
    if (results.every((r) => r === 'email_failed')) continue;
    const saved = await db.rpc('wa_warning_sent', { p_key: key, p_id: w.id });
    if (saved.error)
      console.error(JSON.stringify({ msg: 'wa.warning_failed', code: saved.error.code }));
  }
}
