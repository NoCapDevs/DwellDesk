import { z } from 'zod';
import {
  answerText,
  matchButton,
  matchText,
  needsPeople,
  NOBODY,
  planReply,
  type Answer,
  type PgPeople,
  type Plan,
} from '@dwelldesk/assistant';
import { localDate, paise } from '@dwelldesk/core';
import { categoryLabel } from '@/lib/complaint-categories';
import type { HandleDeps, QueuedMessage } from './handle';
import { replyFor, type InboundResult } from './replies';

type Known = Extract<InboundResult, { result: 'known' }>;

const pgPeople: z.ZodType<PgPeople> = z.object({
  people: z.array(z.object({ id: z.string(), name: z.string(), room: z.string().nullable() })),
  rooms: z.array(z.string()),
  warden: z.string().nullable(),
});

// The figures from wa_answer. A wrong shape is an error, so a missing figure is never sent as 0.
const money = z.number().transform((n) => paise(n));
const date = z.string().transform((d) => localDate(d));
const count = z.number().int().min(0);
const head = { pg: z.string(), today: date };
const owner = { ...head, role: z.literal('owner') };
const warden = { ...head, role: z.literal('warden') };
const both = { ...head, role: z.enum(['owner', 'warden']) };
const answers = {
  today: z.discriminatedUnion('role', [
    z.object({
      ...owner,
      data: z.object({
        ...{ beds: count, filled: count, complaints: count, old_complaints: count },
        ...{ collected: money, late: count, overdue: money, payments: count },
        ...{ rates: count, notices: count, residents: count },
      }),
    }),
    z.object({
      ...warden,
      data: z.object({
        ...{ beds: count, filled: count, complaints: count, old_complaints: count },
        ...{ joining: count, leaving: count, cash_waiting: count },
      }),
    }),
  ]),
  rent_due: (() => {
    const rows = z.array(
      z.object({
        name: z.string(),
        room: z.string().nullable(),
        due: money,
        oldest_due: date.nullable(),
      }),
    );
    return z.discriminatedUnion('role', [
      z.object({ ...owner, data: z.object({ count, total: money, rows }) }),
      z.object({ ...warden, data: z.object({ count, rows }) }),
    ]);
  })(),
  empty_beds: z.object({
    ...both,
    data: z.object({
      ...{ total: count, leaving: count, rooms: count },
      rows: z.array(z.object({ room: z.string(), beds: count, held: count })),
    }),
  }),
  find_resident: z.object({
    ...both,
    data: z.object({
      rows: z.array(
        z.object({
          name: z.string().nullable(),
          room: z.string(),
          bed: z.string(),
          status: z.enum(['staying', 'leaving', 'joining', 'empty', 'blocked']),
          since: date.nullable(),
          joining_on: date.nullable(),
          leaving_on: date.nullable(),
          due: money.nullable(),
          oldest_due: date.nullable(),
          complaints: count,
        }),
      ),
    }),
  }),
  complaints: z.object({
    ...both,
    data: z.object({
      count,
      rows: z.array(
        z.object({
          room: z.string().nullable(),
          category: z.string().transform(categoryLabel),
          fixing: z.boolean(),
          days: count,
        }),
      ),
    }),
  }),
  cash_with_warden: z.discriminatedUnion('role', [
    z.object({
      ...owner,
      data: z.object({ wardens: z.array(z.object({ name: z.string(), count, amount: money })) }),
    }),
    z.object({
      ...warden,
      data: z.object({
        count,
        rows: z.array(z.object({ name: z.string(), amount: money, paid_on: date })),
      }),
    }),
  ]),
};

async function rpc(
  deps: HandleDeps,
  fn: 'wa_people' | 'wa_answer',
  args: Record<string, string | null>,
): Promise<unknown> {
  const { data, error } = await deps.db.rpc(fn, { p_key: deps.key, ...args });
  if (error) throw new Error(`${fn}: ${error.code}`);
  return data;
}

async function figures(
  m: QueuedMessage,
  plan: Extract<Plan, { kind: 'answer' }>,
  deps: HandleDeps,
): Promise<Answer | null> {
  const data = await rpc(deps, 'wa_answer', {
    p_message_id: m.id,
    p_item: plan.item,
    p_tenancy_id: plan.tenancyId,
    p_room: plan.room,
  });
  // They lost their place, or the PG was switched off, since the message was claimed.
  if (data === null) return null;
  const answer = { item: plan.item, ...answers[plan.item].parse(data) } as Answer;
  if (answer.item === 'find_resident' && plan.tenancyId) {
    // Someone changing rooms is in two beds: answer with where they are now.
    const rows = answer.data.rows;
    return {
      ...answer,
      data: { rows: [...rows.filter((r) => r.status !== 'joining'), ...rows].slice(0, 1) },
    };
  }
  return answer;
}

/**
 * The reply to a linked person, and what to record in `matched_as`: a menu item, "choice", or empty
 * when not understood; never a name or an amount. Throws when the figures can't be read, so the
 * message is tried again instead of answered wrongly.
 */
export async function answerFor(
  m: QueuedMessage & { outcome: Known },
  deps: HandleDeps,
): Promise<{ text: string; matched: string }> {
  const { role, pg_name: pg } = m.outcome;
  const button = m.kind === 'button';
  const body = m.kind === 'other' ? '' : (m.body ?? '');
  let people = NOBODY;
  if (button ? body.startsWith('resident:') : needsPeople(body))
    people = pgPeople.parse(await rpc(deps, 'wa_people', { p_message_id: m.id }));

  const u = (button ? matchButton : matchText)(body, role, people);
  const matched = u.kind === 'none' ? '' : u.kind === 'choice' ? 'choice' : u.match.item;
  const plan = planReply(u, { pg, role, site: deps.site, people });
  if (plan.kind === 'text') return { text: plan.text, matched };
  const answer = await figures(m, plan, deps);
  return {
    text: answer
      ? answerText(answer, deps.site)
      : replyFor({ result: 'paused', pg_name: pg }, deps.site)!,
    matched,
  };
}
