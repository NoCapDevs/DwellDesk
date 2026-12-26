import { z } from 'zod';
import {
  matchButton,
  matchText,
  needsPeople,
  NOBODY,
  type PgPeople,
  type Understood,
} from '@dwelldesk/assistant';
import type { HandleDeps, QueuedMessage } from './handle';
import { alertsWord } from './replies';

const pgPeople: z.ZodType<PgPeople> = z.object({
  people: z.array(z.object({ id: z.string(), name: z.string(), room: z.string().nullable() })),
  rooms: z.array(z.string()),
  warden: z.string().nullable(),
});

/**
 * What a linked person's message means, or null for a message we don't read (someone unknown, a
 * linking code, a voice note). Names and rooms are fetched only when the message needs them.
 */
async function understand(m: QueuedMessage, deps: HandleDeps): Promise<Understood | null> {
  if (m.outcome.result !== 'known' || !m.body || m.kind === 'other') return null;
  const button = m.kind === 'button';
  let pg = NOBODY;
  if (button ? m.body.startsWith('resident:') : needsPeople(m.body)) {
    const { data, error } = await deps.db.rpc('wa_people', { p_key: deps.key, p_message_id: m.id });
    if (error) throw new Error(`wa_people: ${error.code}`);
    pg = pgPeople.parse(data);
  }
  return (button ? matchButton : matchText)(m.body, m.outcome.role, pg);
}

/**
 * What to record in `matched_as`: a menu item, "choice", "stop", "start", or empty when not
 * understood. Never a name or an amount. Replies don't use it yet (task 6), so a failure here
 * only costs the record.
 */
export async function matchedAs(m: QueuedMessage, deps: HandleDeps): Promise<string> {
  try {
    if (m.outcome.result === 'known' && m.kind === 'text') {
      const word = alertsWord(m.body);
      if (word) return word;
    }
    const u = await understand(m, deps);
    if (!u || u.kind === 'none') return '';
    return u.kind === 'choice' ? 'choice' : u.match.item;
  } catch {
    console.error(JSON.stringify({ msg: 'wa.match_failed' }));
    return '';
  }
}
