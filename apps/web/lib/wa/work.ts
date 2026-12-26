import { z } from 'zod';
import { record } from './db';
import { dispatchAlerts, dispatchEmails, dispatchWarnings } from './dispatch';
import type { EmailSender } from './email';
import { handleMessage, type HandleDeps, type HandleResult, type QueuedMessage } from './handle';
import type { InboundResult } from './replies';

const PEOPLE_AT_ONCE = 10;
/** Leaves time to finish what was started before the function's 60-second limit. */
const WORK_MS = 25_000;
/** For automatic messages: a send takes up to 12 seconds and recording it 4, which still fits. */
const SEND_MS = 40_000;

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

type WorkDeps = HandleDeps & { email: EmailSender | null };

/**
 * Answers the messages waiting in the queue. Each claim holds one message per person, so people are
 * served side by side and each in order. Whatever is left when time runs out is picked up by the next call.
 */
export async function answerMessages(deps: WorkDeps, now: () => number = Date.now): Promise<void> {
  const until = now() + WORK_MS;
  // First, and on its own: it must get out when the rest is stuck.
  const warned = dispatchWarnings(deps).catch(() =>
    console.error(JSON.stringify({ msg: 'wa.warning_failed' })),
  );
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
  await warned;
}

/**
 * The scheduler's call, each minute while anything waits: messages nobody answered yet, and the automatic
 * messages and emails that are due. Side by side, so that a rent day holds up neither replies nor emails,
 * and each to its end, whatever happens to the others.
 */
export async function doWork(deps: WorkDeps): Promise<void> {
  const parts = await Promise.allSettled([
    answerMessages(deps),
    dispatchAlerts({ ...deps, until: Date.now() + SEND_MS }),
    dispatchEmails({ ...deps, until: Date.now() + WORK_MS }),
  ]);
  for (const p of parts)
    if (p.status === 'rejected') console.error(JSON.stringify({ msg: 'wa.work_failed' }));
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
  const { error } = await record(deps.db, 'wa_inbound_done', {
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
