import { z } from 'zod';
import {
  answerText,
  askReply,
  buttonNeedsPeople,
  matchButton,
  matchText,
  needsPeople,
  NOBODY,
  pgListReply,
  planReply,
  ranReply,
  tapReply,
  withMenu,
  type Answer,
  type Asked,
  type MenuContext,
  type PgPeople,
  type Plan,
  type Ran,
  type Reply,
  type Understood,
} from '@dwelldesk/assistant';
import { localDate, paise } from '@dwelldesk/core';
import { categoryLabel } from '@/lib/complaint-categories';
import type { WaRpc } from './db';
import type { HandleDeps, QueuedMessage } from './handle';
import { alertsReply, alertsWord, linkedText, replyFor } from './replies';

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

const asked: z.ZodType<Asked> = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('asked'),
    id: z.uuid(),
    action: z.literal('record_cash'),
    name: z.string(),
    room: z.string(),
    amount: money,
    repeated: z.boolean(),
  }),
  z.object({ status: z.literal('too_much'), max: money }),
  z.object({ status: z.literal('gone') }),
]);
const ran: z.ZodType<Ran> = z.discriminatedUnion('status', [
  z.object({
    status: z.enum(['saved', 'already_saved']),
    action: z.literal('record_cash'),
    name: z.string(),
    amount: money,
    waiting: z.boolean(),
    at: z.string(),
  }),
  z.object({ status: z.enum(['cancelled', 'was_cancelled', 'expired', 'stale']) }),
  z.object({ status: z.literal('refused'), reason: z.string() }),
]);

async function rpc(
  deps: HandleDeps,
  fn: Extract<
    WaRpc,
    | 'wa_people'
    | 'wa_answer'
    | 'wa_pgs'
    | 'wa_set_alerts'
    | 'wa_ask_action'
    | 'wa_run_action'
    | 'wa_waiting'
  >,
  args: Record<string, string | boolean | object | null>,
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

async function pgList(
  m: QueuedMessage,
  deps: HandleDeps,
  page: number,
  heading: string,
): Promise<Reply> {
  const pgs = z
    .array(
      z.object({ id: z.string(), name: z.string(), area: z.string().nullable(), city: z.string() }),
    )
    .parse(await rpc(deps, 'wa_pgs', { p_message_id: m.id }));
  // They lost their place everywhere since the message arrived.
  if (pgs.length === 0) return { text: replyFor({ result: 'unknown' }, deps.site) };
  return pgListReply(pgs, page, heading);
}

/**
 * The reply, and what to record in `matched_as`: a menu item, "choice" and so on, or empty when not
 * understood; never a name or an amount. Throws when something can't be read, so the message is
 * tried again instead of answered wrongly.
 */
export async function answerFor(
  m: QueuedMessage,
  deps: HandleDeps,
): Promise<{ reply: Reply; matched: string }> {
  const { outcome } = m;
  const button = m.kind === 'button';
  const body = m.kind === 'other' ? '' : (m.body ?? '');
  const word =
    m.kind === 'text' && (outcome.result === 'known' || outcome.result === 'choose')
      ? alertsWord(body)
      : null;
  let alerts: string | null = null;
  if (word) {
    await rpc(deps, 'wa_set_alerts', { p_wa_id: m.from, p_on: word === 'start' });
    alerts = alertsReply(word === 'start');
  }

  if (outcome.result === 'choose') {
    if (alerts) return { reply: { text: alerts }, matched: word! };
    const u = button ? matchButton(body, 'warden', NOBODY) : null;
    const page = u?.kind === 'change_pg' ? u.page : 1;
    return {
      reply: await pgList(m, deps, page, 'You have more than one PG.'),
      matched: 'change_pg',
    };
  }
  if (outcome.result !== 'known' && outcome.result !== 'linked')
    return { reply: { text: replyFor(outcome, deps.site) }, matched: '' };

  const c: MenuContext = {
    pg: outcome.pg_name,
    pgId: outcome.property_id,
    role: outcome.role,
    pgs: outcome.pgs,
  };
  if (outcome.result === 'linked') {
    return {
      reply: c.pgs > 1 ? await pgList(m, deps, 1, linkedText(null)) : withMenu(linkedText(c.pg), c),
      matched: '',
    };
  }
  if (alerts) return { reply: withMenu(alerts, c), matched: word! };

  let people = NOBODY;
  if (button ? buttonNeedsPeople(body) : needsPeople(body))
    people = pgPeople.parse(await rpc(deps, 'wa_people', { p_message_id: m.id }));
  const u = (button ? matchButton : matchText)(body, c.role, people);
  const matched = MATCHED[u.kind] ?? (u.kind === 'match' ? u.match.item : u.kind);
  const plan = planReply(u, c, deps.site);
  if (plan.kind === 'reply') return { reply: plan.reply, matched };
  if (plan.kind === 'pgs')
    return { reply: await pgList(m, deps, plan.page, `Now: *${c.pg}*`), matched };
  if (plan.kind === 'yes') {
    const open = z.boolean().parse(await rpc(deps, 'wa_waiting', { p_message_id: m.id }));
    return { reply: open ? tapReply(c) : plan.reply, matched };
  }

  // Null: they lost their place, or the PG was switched off, since the message was claimed.
  const paused = { text: replyFor({ result: 'paused', pg_name: c.pg }, deps.site) };
  if (plan.kind === 'ask') {
    const data = await rpc(deps, 'wa_ask_action', {
      p_message_id: m.id,
      p_action: plan.action,
      p_details: { tenancy_id: plan.tenancyId, amount: plan.amount },
    });
    return { reply: data === null ? paused : askReply(asked.parse(data), c, deps.site), matched };
  }
  if (plan.kind === 'run') {
    const data = await rpc(deps, 'wa_run_action', {
      p_message_id: m.id,
      p_action_id: plan.id,
      p_confirm: plan.yes,
    });
    return {
      reply: data === null ? paused : ranReply(ran.parse(data), c),
      matched: plan.yes ? 'confirm' : 'cancel',
    };
  }
  const answer = await figures(m, plan, deps);
  return { reply: answer ? withMenu(answerText(answer, deps.site), c) : paused, matched };
}
const MATCHED: Partial<Record<Understood['kind'], string>> = {
  none: '',
  changed: 'change_pg',
  ask_who: 'find_resident',
  gone: 'find_resident',
};
