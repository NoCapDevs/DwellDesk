import { diffDays, formatDate, formatINR, type LocalDate, type Paise } from '@dwelldesk/core';
import type { Role, Understood } from './match';
import { choiceReply, labelOf, withMenu, type MenuContext, type Reply } from './menu';
import type { MenuItem } from './words';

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
          [d.residents, (n) => `${many(n, 'new resident')} to approve`],
          [d.rates, (n) => `${many(n, 'rent')} to approve`],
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
  | { kind: 'ask'; action: 'record_cash'; tenancyId: string; amount: Paise }
  /** Confirm or Cancel (`wa_run_action`), then `ranReply`. */
  | { kind: 'run'; id: string; yes: boolean }
  /** `tapReply` if a question is open (`wa_waiting`); otherwise `reply`. */
  | { kind: 'yes'; reply: Reply }
  | { kind: 'reply'; reply: Reply };

/** The rest of the actions comes with task 9; until then, where to do them on the web. */
const SOON = {
  record_cash: { owner: 'rent', warden: 'cash' },
  approvals: { owner: '', warden: '' },
  complaint_fixed: { owner: 'complaints', warden: 'complaints' },
} as const;
const isSoon = (item: MenuItem): item is keyof typeof SOON => item in SOON;

/** The reply, or what to fetch for it. `site` is the web app's address. */
export function planReply(u: Understood, c: MenuContext, site: string): Plan {
  const say = (body: string): Plan => ({
    kind: 'reply',
    reply: withMenu(`*${c.pg}*\n${body}`, c),
  });
  const soon = (item: keyof typeof SOON) =>
    say(
      `${labelOf(item, c.role)} is coming to WhatsApp soon. Nothing was saved. For now, use the web: ${[site, c.role, SOON[item][c.role]].filter(Boolean).join('/')}`,
    );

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
    case 'choice': {
      const options = u.options.filter((o) => o.allowed);
      const [first] = options;
      if (!first) return say('Only the owner can do this.');
      // Two people for the same action: nothing to choose yet.
      if (isSoon(first.item) && options.every((o) => o.item === first.item))
        return soon(first.item);
      return { kind: 'reply', reply: choiceReply(options, c) };
    }
    case 'match': {
      const m = u.match;
      if (!m.allowed) return say('Only the owner can do this.');
      if (m.item === 'find_resident')
        return { kind: 'answer', item: m.item, tenancyId: m.person?.id ?? null, room: m.room };
      if (m.item === 'record_cash' && m.person && m.amount !== null)
        return { kind: 'ask', action: m.item, tenancyId: m.person.id, amount: m.amount };
      if (isSoon(m.item)) return soon(m.item);
      return { kind: 'answer', item: m.item as AnswerItem, tenancyId: null, room: null };
    }
  }
}
