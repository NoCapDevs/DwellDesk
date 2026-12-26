import { z } from 'zod';
import {
  answerText,
  askReply,
  buttonNeedsPeople,
  decidedReply,
  fixedReply,
  itemReply,
  matchButton,
  matchText,
  needsPeople,
  NOBODY,
  pgListReply,
  planReply,
  ranReply,
  tapReply,
  waitingReply,
  whoReply,
  whyReply,
  withMenu,
  type Answer,
  type Asked,
  type Decided,
  type Item,
  type MenuContext,
  type OpenComplaints,
  type PgPeople,
  type Plan,
  type Ran,
  type Reply,
  type Seen,
  type Understood,
  type Waiting,
} from '@dwelldesk/assistant';
import { localDate, paise } from '@dwelldesk/core';
import { categoryLabel } from '@/lib/complaint-categories';
import type { WaRpc } from './db';
import type { HandleDeps, QueuedMessage } from './handle';
import {
  alertsReply,
  alertsWord,
  linkedText,
  onTheWebText,
  replyFor,
  residentReply,
  residentTapReply,
} from './replies';
import { VIEW_PATH } from './templates';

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

const complaint = {
  action: z.literal('complaint_fixed'),
  note: z.string(),
  room: z.string().nullable(),
};
const askedCash = z.object({
  status: z.literal('asked'),
  id: z.uuid(),
  action: z.literal('record_cash'),
  name: z.string(),
  room: z.string(),
  amount: money,
  repeated: z.boolean(),
});
const asked: z.ZodType<Asked> = z.union([
  askedCash,
  z.object({ status: z.literal('asked'), id: z.uuid(), ...complaint }),
  z.object({ status: z.literal('draft'), id: z.uuid() }),
  z.object({ status: z.literal('too_much'), max: money }),
  z.object({ status: z.enum(['gone', 'expired', 'already_fixed']) }),
]);
const ran: z.ZodType<Ran> = z.union([
  z.object({ status: z.enum(['saved', 'already_saved']), ...complaint, at: z.string() }),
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

const openComplaints: z.ZodType<OpenComplaints> = z.object({
  count,
  rows: z.array(z.object({ id: z.uuid(), note: z.string(), room: z.string().nullable() })),
});

const itemBase = {
  id: z.uuid(),
  state: z.enum(['waiting', 'approved', 'sent_back', 'flagged']),
  handled: z
    .object({
      ...{ by: z.string(), me: z.boolean(), at: z.string() },
      channel: z.enum(['web', 'whatsapp']),
    })
    .optional(),
};
const item: z.ZodType<Item> = z.discriminatedUnion('what', [
  z.object({
    ...itemBase,
    what: z.literal('payment'),
    ...{ name: z.string(), room: z.string().nullable(), amount: money },
    method: z.enum(['cash', 'upi', 'deposit']),
    ...{ upi_ref: z.string().nullable(), paid_on: date, by: z.string().nullable() },
  }),
  z.object({
    ...itemBase,
    what: z.literal('handover'),
    ...{ by: z.string(), handed_on: date, count, amount: money },
    rows: z.array(z.object({ name: z.string(), amount: money })),
  }),
  z.object({
    ...itemBase,
    what: z.literal('resident'),
    ...{ name: z.string(), room: z.string().nullable(), tenancy_id: z.uuid(), rent: money },
    ...{ standard: money.nullable(), deposit: money.nullable(), joining_on: date },
    by: z.string().nullable(),
  }),
]);
const waiting: z.ZodType<Waiting> = z.discriminatedUnion('status', [
  z.object({ status: z.literal('not_owner') }),
  z.object({
    ...{ status: z.literal('ok'), count, more: z.boolean(), notices: count },
    rows: z.array(item),
  }),
]);
const seen: z.ZodType<Seen> = z.discriminatedUnion('status', [
  z.object({ status: z.literal('not_owner') }),
  z.object({ status: z.literal('stale') }),
  z.object({ status: z.literal('ok'), item }),
]);
const decided: z.ZodType<Decided> = z.discriminatedUnion('status', [
  z.object({ status: z.enum(['not_owner', 'stale']) }),
  z.object({ status: z.literal('handled'), item }),
  z.object({
    status: z.literal('done'),
    decision: z.enum(['approve', 'back', 'flag']),
    reason: z.string().nullable(),
    item,
  }),
  z.object({ status: z.literal('refused'), reason: z.string() }),
]);

const residentTaps = z.enum(['thanks', 'reopened', 'open', 'too_late', 'gone']);

async function rpc(
  deps: HandleDeps,
  fn: Extract<
    WaRpc,
    | 'wa_people'
    | 'wa_answer'
    | 'wa_pgs'
    | 'wa_ask_action'
    | 'wa_run_action'
    | 'wa_fix_complaint'
    | 'wa_resident_tap'
    | 'wa_resident_code'
    | 'wa_waiting'
    | 'wa_open_complaints'
    | 'wa_approvals'
    | 'wa_approval'
    | 'wa_decide'
  >,
  args: Record<string, string | number | boolean | object | null>,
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
    m.kind === 'text' && ['known', 'choose', 'paused'].includes(outcome.result)
      ? alertsWord(body)
      : null;
  const alerts = word && alertsReply(word === 'start');

  if (outcome.result === 'resident' || outcome.result === 'resident_button') {
    const tap =
      outcome.result === 'resident_button'
        ? residentTaps.parse(await rpc(deps, 'wa_resident_tap', { p_message_id: m.id }))
        : null;
    let page = '';
    if (tap === null || tap === 'too_late') {
      const code = z.string().parse(await rpc(deps, 'wa_resident_code', { p_message_id: m.id }));
      page = deps.site + VIEW_PATH + code;
    }
    const pg = outcome.pg_name;
    return {
      reply: { text: tap ? residentTapReply(tap, pg, page) : residentReply(pg, page) },
      matched: tap ? 'resident_button' : 'resident',
    };
  }

  if (alerts && outcome.result !== 'known') return { reply: { text: alerts }, matched: word };
  if (outcome.result === 'choose') {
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
      reply:
        c.pgs > 1
          ? await pgList(m, deps, 1, linkedText(null, outcome.messages))
          : withMenu(linkedText(c.pg, outcome.messages), c),
      matched: '',
    };
  }
  if (alerts) return { reply: withMenu(alerts, c), matched: word };

  let people = NOBODY;
  if (button ? buttonNeedsPeople(body) : needsPeople(body))
    people = pgPeople.parse(await rpc(deps, 'wa_people', { p_message_id: m.id }));
  const u = (button ? matchButton : matchText)(body, c.role, people);
  const matched = MATCHED[u.kind] ?? (u.kind === 'match' ? u.match.item : u.kind);
  const plan = planReply(u, c);
  if (!outcome.actions && (ACTION_ITEMS.has(matched) || ACTION_PLANS.has(plan.kind)))
    return { reply: withMenu(onTheWebText(c.pg, deps.site), c), matched };
  if (plan.kind === 'reply') return { reply: plan.reply, matched };
  if (plan.kind === 'pgs')
    return { reply: await pgList(m, deps, plan.page, `Now: *${c.pg}*`), matched };
  if (plan.kind === 'yes') {
    const open = z.boolean().parse(await rpc(deps, 'wa_waiting', { p_message_id: m.id }));
    return { reply: open ? tapReply(c) : plan.reply, matched };
  }

  // Null: they lost their place, or the PG was switched off, since the message was claimed.
  const paused = { text: replyFor({ result: 'paused', pg_name: c.pg }, deps.site) };
  const ask = async (action: string, details: object) => {
    const args = { p_message_id: m.id, p_action: action, p_details: details };
    const data = await rpc(deps, 'wa_ask_action', args);
    return data === null ? null : asked.parse(data);
  };
  if (plan.kind === 'ask') {
    const a = await ask(plan.action, plan.details);
    return { reply: a ? askReply(a, c, deps.site, 'draft' in plan.details) : paused, matched };
  }
  if (plan.kind === 'who') {
    const a = await ask('cash_draft', { amount: plan.amount });
    if (a?.status === 'draft')
      return { reply: whoReply(plan.options, plan.amount, a.id, c), matched };
    return { reply: a ? askReply(a, c, deps.site) : paused, matched };
  }
  if (plan.kind === 'fixed') {
    const data = await rpc(deps, 'wa_open_complaints', { p_message_id: m.id, p_room: plan.room });
    if (data === null) return { reply: paused, matched };
    const open = openComplaints.parse(data);
    const [one] = open.rows;
    if (!one || open.rows.length > 1) return { reply: fixedReply(open, plan.room, c), matched };
    const a = await ask('complaint_fixed', { complaint_id: one.id });
    return { reply: a ? askReply(a, c, deps.site) : paused, matched };
  }
  if (plan.kind === 'mark') {
    const data = await rpc(deps, 'wa_fix_complaint', {
      p_message_id: m.id,
      p_complaint_id: plan.complaintId,
    });
    return { reply: data === null ? paused : ranReply(ran.parse(data), c), matched };
  }
  if (plan.kind === 'approvals') {
    const data = await rpc(deps, 'wa_approvals', { p_message_id: m.id, p_page: plan.page });
    return {
      reply: data === null ? paused : waitingReply(waiting.parse(data), plan.page, c, deps.site),
      matched,
    };
  }
  if (plan.kind === 'see' || plan.kind === 'why') {
    const about = { p_message_id: m.id, p_what: plan.what, p_id: plan.id };
    const data = await rpc(deps, 'wa_approval', about);
    const say = plan.kind === 'see' ? itemReply : whyReply;
    return { reply: data === null ? paused : say(seen.parse(data), c, deps.site), matched };
  }
  if (plan.kind === 'decide') {
    const data = await rpc(deps, 'wa_decide', {
      ...{ p_message_id: m.id, p_what: plan.what, p_id: plan.id },
      ...{ p_decision: plan.decision, p_reason: plan.reason },
    });
    return {
      reply: data === null ? paused : decidedReply(decided.parse(data), c),
      matched: { approve: 'approve', back: 'send_back', flag: 'flag' }[plan.decision],
    };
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
/** What needs the PG's "actions" switch: starting one, and every step of one already started. */
const ACTION_ITEMS = new Set(['record_cash', 'complaint_fixed']);
const ACTION_PLANS = new Set<Plan['kind']>(['decide', 'why', 'run']);
const MATCHED: Partial<Record<Understood['kind'], string>> = {
  none: '',
  changed: 'change_pg',
  ask_who: 'find_resident',
  gone: 'find_resident',
  pick: 'record_cash',
  fixed: 'complaint_fixed',
  mark: 'complaint_fixed',
  see: 'approvals',
  why: 'approvals',
};
