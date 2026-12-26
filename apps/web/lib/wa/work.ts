import { z } from 'zod';
import { dispatchAlerts, dispatchEmails } from './dispatch';
import type { EmailSender } from './email';
import { handleMessage, type HandleDeps, type HandleResult, type QueuedMessage } from './handle';
import type { InboundResult } from './replies';

const PEOPLE_AT_ONCE = 10;
/** Leaves time to finish what was started before the function's 60-second limit. */
const WORK_MS = 25_000;

const claimed = z.array(
  z.object({
    id: z.string(),
    attempt: z.number(),
    from: z.string(),
    kind: z.enum(['text', 'button', 'other', 'link', 'link_failed']),
    body: z.string().nullable(),
    outcome: z.custom<InboundResult>((o) => typeof (o as InboundResult)?.result === 'string'),
  }),
);

/**
 * Answers the messages waiting in the queue, then sends the alerts and emails that are due. Each claim
 * holds one message per person, so people are served side by side and each in order. Whatever
 * is left when time runs out is picked up by the next call (the scheduler runs every minute).
 */
export async function doWork(
  deps: HandleDeps & { email: EmailSender | null },
  now: () => number = Date.now,
): Promise<void> {
  const until = now() + WORK_MS;
  while (now() < until) {
    const { data, error } = await deps.db.rpc('wa_claim_inbound', {
      p_key: deps.key,
      p_limit: PEOPLE_AT_ONCE,
    });
    if (error) {
      console.error(JSON.stringify({ msg: 'wa.claim_failed', code: error.code }));
      break;
    }
    const batch = claimed.parse(data);
    if (batch.length === 0) break;
    await Promise.all(batch.map((m) => finish(m, deps)));
  }
  await dispatchAlerts({ ...deps, until });
  await dispatchEmails({ ...deps, until });
}

async function finish(raw: z.infer<typeof claimed>[number], deps: HandleDeps): Promise<void> {
  // A linking message arrives as text; the database files it as "link".
  const kind = raw.kind === 'link' || raw.kind === 'link_failed' ? 'text' : raw.kind;
  const m: QueuedMessage = { ...raw, kind };
  let result: HandleResult;
  try {
    result = await handleMessage(m, deps);
  } catch {
    console.error(JSON.stringify({ msg: 'wa.handle_failed' }));
    result = { ok: false, error: 'crash', retry: true };
  }
  const { error } = await deps.db.rpc('wa_inbound_done', {
    p_key: deps.key,
    p_id: m.id,
    p_attempt: m.attempt,
    p_ok: result.ok,
    p_error: result.ok ? '' : result.error,
    p_retry: result.ok ? false : result.retry,
    p_matched_as: result.matched ?? '',
  });
  if (error) console.error(JSON.stringify({ msg: 'wa.done_failed', code: error.code }));
}
