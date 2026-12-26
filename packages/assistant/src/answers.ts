import { diffDays, formatDate, formatINR, type LocalDate, type Paise } from '@dwelldesk/core';
import type { Match, Role, Understood } from './match';
import type { BackReason, Decision, ItemKind } from './approvals';
import { choiceReply, withMenu, type MenuContext, type Reply } from './menu';

/** All WhatsApp wording for answers. Spec: docs/specs/2026-12-26-wa-task-6-answers/spec.md */

/** The figures for each answer, from the database (`wa_answer`). Lists hold at most 10 rows. */
export interface Figures {
  today: {
    beds: number;
    filled: number;
    complaints: number;
    old_complaints: number;
    /** Owner only. */
    collected?: Paise | undefined;
    late?: number | undefined;
    overdue?: Paise | undefined;
    payments?: number | undefined;
    rates?: number | undefined;
    notices?: number | undefined;
    residents?: number | undefined;
    /** Warden only. */
    joining?: number | undefined;
    leaving?: number | undefined;
    cash_waiting?: number | undefined;
  };
  rent_due: {
    count: number;
    /** Owner only. */
    total?: Paise | undefined;
    rows: { name: string; room: string | null; due: Paise; oldest_due: LocalDate | null }[];
  };
  empty_beds: {
    total: number;
    leaving: number;
    rooms: number;
    rows: { room: string; beds: number; held: number }[];
  };
  find_resident: {
    rows: {
      name: string | null;
      room: string;
      bed: string;
      status: 'staying' | 'leaving' | 'joining' | 'empty' | 'blocked';
      since: LocalDate | null;
      joining_on: LocalDate | null;
      leaving_on: LocalDate | null;
      due: Paise | null;
      oldest_due: LocalDate | null;
      complaints: number;
    }[];
  };
  complaints: {
    count: number;
    /** `category` in words. */
    rows: { room: string | null; category: string; fixing: boolean; days: number }[];
  };
  cash_with_warden: {
    /** Owner. */
    wardens?: { name: string; count: number; amount: Paise }[] | undefined;
    /** Warden: own entries, and never a sum. */
    count?: number | undefined;
    rows?: { name: string; amount: Paise; paid_on: LocalDate }[] | undefined;
  };
}
export type AnswerItem = keyof Figures;
export type Answer = {
  [I in AnswerItem]: { item: I; pg: string; role: Role; today: LocalDate; data: Figures[I] };
}[AnswerItem];

const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? '';

/** First names; the first letter of the last name is added where two in the list are the same. */
export function shortNames(names: readonly string[]): string[] {
  const firsts = names.map(firstName);
  return names.map((name, i) => {
    const first = firsts[i]!;
    const last = name.trim().split(/\s+/).slice(1).at(-1);
    const shared = firsts.some((f, j) => j !== i && f === first && names[j] !== name);
    return shared && last ? `${first} ${[...last][0]}` : first;
  });
}

function late(oldest: LocalDate | null, today: LocalDate): string {
  if (!oldest) return '';
  const days = diffDays(oldest, today);
  if (days > 0) return ` · ${many(days, 'day')} late`;
  return days === 0 ? ' · due today' : ` · due ${formatDate(oldest)}`;
}

/** The reply for one of the six answers. `site` is the web app's address. */
export function answerText(a: Answer, site: string): string {
  const base = `${site}/${a.role}`;
  const rest = (total: number, shown: number, path: string) =>
    total > shown ? [`and ${total - shown} more: ${base}/${path}`] : [];
  const lines = (title: string, body: string[]) => [`*${a.pg}* · ${title}`, ...body].join('\n');

  switch (a.item) {
    case 'today': {
      const d = a.data;
      const body = [`Beds: ${d.filled} of ${d.beds} filled`];
      if (a.role === 'owner') {
        body.push(`Collected this month: ${formatINR(d.collected ?? (0 as Paise))}`);
        if (d.late)
          body.push(`Late: ${many(d.late, 'resident')}, ${formatINR(d.overdue ?? (0 as Paise))}`);
      }
      const todo = (
        [
          // Joined through a link, and older applications.
          [(d.residents ?? 0) + (d.rates ?? 0), (n) => `${many(n, 'new resident')} to approve`],
          [d.payments, (n) => `${many(n, 'payment')} to check`],
          [d.notices, (n) => `${many(n, 'notice')} to confirm`],
          a.role === 'owner'
            ? [d.old_complaints, (n) => `${many(n, 'complaint')} open over 2 days`]
            : [
                d.complaints,
                (n) =>
                  `${many(n, 'open complaint')}${d.old_complaints ? `, ${d.old_complaints} over 2 days` : ''}`,
              ],
          [d.joining, (n) => `${n} joining this week`],
          [d.leaving, (n) => `${n} leaving this week`],
          [d.cash_waiting, (n) => `${many(n, 'cash entry', 'cash entries')} waiting for the owner`],
        ] as [number | undefined, (n: number) => string][]
      ).flatMap(([n, text]) => (n ? [`• ${text(n)}`] : []));
      body.push('', ...(todo.length > 0 ? ['Needs you:', ...todo] : ['Nothing needs you now.']));
      return lines('Today', body);
    }

    case 'rent_due': {
      const { count, total, rows } = a.data;
      if (count === 0) return lines('Rent due', ['No rent is due.']);
      const names = shortNames(rows.map((r) => r.name));
      return lines('Rent due', [
        ...(total === undefined ? [] : [`${formatINR(total)} from ${many(count, 'resident')}`]),
        ...rows.map(
          (r, i) =>
            `${i + 1}. ${names[i]} · ${r.room ?? 'moved out'} · ${formatINR(r.due)}${late(r.oldest_due, a.today)}`,
        ),
        ...rest(count, rows.length, 'rent'),
      ]);
    }

    case 'empty_beds': {
      const { total, leaving, rooms, rows } = a.data;
      return lines(total === 0 ? 'No empty beds' : many(total, 'empty bed'), [
        ...rows.map((r) => {
          const held =
            r.held === 0
              ? ''
              : r.held === r.beds
                ? ' (joining link sent)'
                : ` (joining link sent for ${r.held})`;
          return `${r.room}: ${many(r.beds, 'bed')}${held}`;
        }),
        ...(rooms > rows.length
          ? [`and ${many(rooms - rows.length, 'more room', 'more rooms')}: ${base}/beds`]
          : []),
        ...(leaving > 0 ? [`Leaving soon: ${leaving}`] : []),
      ]);
    }

    case 'find_resident': {
      const { rows } = a.data;
      const [only] = rows;
      if (!only) return lines('Not found', ['They may have moved out.']);
      const owes = (r: (typeof rows)[number]) =>
        r.due ? `${formatINR(r.due)}${late(r.oldest_due, a.today).replace(' · ', ', ')}` : '';
      const stay = (r: (typeof rows)[number]) =>
        r.status === 'joining'
          ? `Joining ${r.joining_on ? formatDate(r.joining_on, true) : 'soon'}`
          : `Staying since ${r.since ? formatDate(r.since, true) : ''}`;
      if (rows.length === 1 && only.name) {
        return lines(`${firstName(only.name)}, room ${only.room}, bed ${only.bed}`, [
          stay(only),
          ...(only.leaving_on ? [`Leaving ${formatDate(only.leaving_on, true)}`] : []),
          only.due ? `Rent due: ${owes(only)}` : 'No rent due',
          ...(only.complaints > 0 ? [`Open complaints: ${only.complaints}`] : []),
        ]);
      }
      const names = shortNames(rows.map((r) => r.name ?? ''));
      const shown = rows.slice(0, 10);
      return lines(`Room ${only.room}`, [
        ...shown.map((r, i) => {
          if (!r.name) return `${r.bed}: ${r.status === 'blocked' ? 'not in use' : 'empty'}`;
          const more = [
            r.status === 'joining' && r.joining_on ? `joining ${formatDate(r.joining_on)}` : '',
            r.leaving_on ? `leaving ${formatDate(r.leaving_on)}` : '',
            r.due ? `owes ${owes(r)}` : '',
          ].filter(Boolean);
          return [`${r.bed}: ${names[i]}`, ...more].join(' · ');
        }),
        ...rest(rows.length, shown.length, 'beds'),
      ]);
    }

    case 'complaints': {
      const { count, rows } = a.data;
      if (count === 0) return lines('Complaints', ['No open complaints.']);
      return lines(many(count, 'open complaint'), [
        ...rows.map(
          (r, i) =>
            `${i + 1}. ${r.room ?? 'moved out'} · ${r.category} · ${r.days === 0 ? 'today' : many(r.days, 'day')}${r.fixing ? ' · being fixed' : ''}`,
        ),
        ...rest(count, rows.length, 'complaints'),
      ]);
    }

    case 'cash_with_warden': {
      const { wardens, count = 0, rows = [] } = a.data;
      if (wardens) {
        if (wardens.length === 0)
          return lines('Cash with warden', ['No cash is waiting for your OK.']);
        const names = shortNames(wardens.map((w) => w.name));
        const line = (w: (typeof wardens)[number]) =>
          `${formatINR(w.amount)} in ${many(w.count, 'entry', 'entries')}`;
        if (wardens.length === 1)
          return lines(`Cash with ${names[0]}`, [`${line(wardens[0]!)}, waiting for your OK`]);
        return lines('Cash with wardens', [
          ...wardens.map((w, i) => `${names[i]}: ${line(w)}`),
          'Waiting for your OK',
        ]);
      }
      if (count === 0) return lines('Your cash', ['Nothing is waiting for the owner.']);
      const names = shortNames(rows.map((r) => r.name));
      return lines('Your cash', [
        'Waiting for the owner’s OK:',
        ...rows.map(
          (r, i) => `${i + 1}. ${names[i]} · ${formatINR(r.amount)} · ${formatDate(r.paid_on)}`,
        ),
        ...rest(count, rows.length, 'cash'),
      ]);
    }
  }
}

// ---------------------------------------------------------------------------
// From what was understood to a reply
// ---------------------------------------------------------------------------
export type Plan =
  /** Get these figures, then `answerText`. */
  | { kind: 'answer'; item: AnswerItem; tenancyId: string | null; room: string | null }
  /** Get their PGs, then `pgListReply`. */
  | { kind: 'pgs'; page: number }
  /** Keep the action (`wa_ask_action`), then `askReply`. */
  | { kind: 'ask'; action: 'record_cash'; details: { tenancy_id: string; amount: Paise } }
  | { kind: 'ask'; action: 'record_cash'; details: { tenancy_id: string; draft: string } }
  | { kind: 'ask'; action: 'complaint_fixed'; details: { complaint_id: string } }
  /** Keep the amount (`wa_ask_action`, "cash_draft"), then `whoReply`. */
  | { kind: 'who'; amount: Paise; options: Match[] }
  /** Get the open complaints (`wa_open_complaints`): ask about the only one, or `fixedReply`. */
  | { kind: 'fixed'; room: string | null }
  /** `wa_fix_complaint`, then `ranReply`. */
  | { kind: 'mark'; complaintId: string }
  /** `wa_approvals`, then `waitingReply`. */
  | { kind: 'approvals'; page: number }
  /** `wa_approval`, then `itemReply` or `whyReply`. */
  | { kind: 'see'; what: ItemKind; id: string }
  | { kind: 'why'; what: ItemKind; id: string }
  /** `wa_decide`, then `decidedReply`. */
  | {
      kind: 'decide';
      what: ItemKind;
      id: string;
      decision: Decision;
      reason: BackReason | null;
    }
  /** Confirm or Cancel (`wa_run_action`), then `ranReply`. */
  | { kind: 'run'; id: string; yes: boolean }
  /** `tapReply` if a question is open (`wa_waiting`); otherwise `reply`. */
  | { kind: 'yes'; reply: Reply }
  | { kind: 'reply'; reply: Reply };

/** The reply, or what to fetch for it. */
export function planReply(u: Understood, c: MenuContext): Plan {
  const say = (body: string): Plan => ({
    kind: 'reply',
    reply: withMenu(`*${c.pg}*\n${body}`, c),
  });
  const notYours = () => say('Only the owner can do this.');
  const howToRecord = () =>
    say('To record cash, type the amount and who paid, like _cash 6000 rahul_ or _6k cash 204_.');

  const unclear = `*${c.pg}*\nI didn’t get that. Pick one from the menu, or type a name or room.`;

  switch (u.kind) {
    case 'none':
      return { kind: 'reply', reply: withMenu(unclear, c) };
    case 'yes':
      return { kind: 'yes', reply: withMenu(unclear, c) };
    case 'confirm':
      return { kind: 'run', id: u.id, yes: u.yes };
    case 'menu':
      return say('Tap Menu to choose, or type a name or room.');
    case 'ask_who':
      return say('Type a name or room, like _rahul_ or _204_.');
    case 'gone':
      return say('Not found. They may have moved out.');
    case 'changed':
      return { kind: 'reply', reply: withMenu(`You’re now on *${c.pg}*`, c) };
    case 'change_pg':
      return c.pgs > 1 ? { kind: 'pgs', page: u.page } : say('This is your only PG on WhatsApp.');
    case 'pick':
      return {
        kind: 'ask',
        action: 'record_cash',
        details: { tenancy_id: u.tenancyId, draft: u.draft },
      };
    case 'fixed':
      return { kind: 'ask', action: 'complaint_fixed', details: { complaint_id: u.complaintId } };
    case 'mark':
      return u;
    case 'approvals':
    case 'see':
    case 'why':
    case 'decide':
      return c.role === 'owner' ? u : notYours();
    case 'choice': {
      const options = u.options.filter((o) => o.allowed);
      const [first] = options;
      if (!first) return notYours();
      if (options.every((o) => o.item === 'record_cash')) {
        const amount = first.item === 'record_cash' ? first.amount : null;
        return amount !== null && options.every((o) => o.person && o.amount === amount)
          ? { kind: 'who', amount, options }
          : howToRecord();
      }
      if (options.every((o) => o.item === 'complaint_fixed'))
        return say('Type one room at a time, like _204 fixed_.');
      // Anything else is chosen by what it is, so an action appears once.
      const seen = new Set<string>();
      const each = options.filter((o) => {
        if (o.item === 'find_resident') return true;
        return !seen.has(o.item) && Boolean(seen.add(o.item));
      });
      const bare = each.map((o) =>
        o.item === 'record_cash' ? { ...o, person: null, room: null } : o,
      );
      return { kind: 'reply', reply: choiceReply(bare, c) };
    }
    case 'match': {
      const m = u.match;
      if (!m.allowed) return notYours();
      if (m.item === 'find_resident')
        return { kind: 'answer', item: m.item, tenancyId: m.person?.id ?? null, room: m.room };
      if (m.item === 'record_cash')
        return m.person && m.amount !== null
          ? {
              kind: 'ask',
              action: m.item,
              details: { tenancy_id: m.person.id, amount: m.amount },
            }
          : howToRecord();
      if (m.item === 'complaint_fixed') return { kind: 'fixed', room: m.room };
      if (m.item === 'approvals') return { kind: 'approvals', page: 1 };
      return { kind: 'answer', item: m.item, tenancyId: null, room: null };
    }
  }
}
