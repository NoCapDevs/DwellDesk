import { diffDays, formatDate, formatINR, type LocalDate, type Paise } from '@dwelldesk/core';
import type { Match, Person, PgPeople, Role, Understood } from './match';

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
export interface ReplyContext {
  /** The PG's name. */
  pg: string;
  role: Role;
  site: string;
  people: PgPeople;
}
export type Plan =
  /** Get these figures, then `answerText`. */
  | { kind: 'answer'; item: AnswerItem; tenancyId: string | null; room: string | null }
  | { kind: 'text'; text: string };

/** Actions come with tasks 8 and 9; until then, where to do them on the web. */
const SOON = {
  record_cash: { label: 'Record cash', path: { owner: 'rent', warden: 'cash' } },
  approvals: { label: 'Approvals', path: { owner: '', warden: '' } },
  complaint_fixed: {
    label: 'Complaint fixed',
    path: { owner: 'complaints', warden: 'complaints' },
  },
} as const;

export const helpText = (pg: string, role: Role): string =>
  `*${pg}*\nI didn’t get that. You can type: today, rent due, empty beds, complaints, ${
    role === 'owner' ? 'cash with warden' : 'cash with me'
  }, or a name or room.`;

export function planReply(u: Understood, c: ReplyContext): Plan {
  const text = (body: string): Plan => ({ kind: 'text', text: `*${c.pg}*\n${body}` });
  const link = (item: keyof typeof SOON) =>
    [c.site, c.role, SOON[item].path[c.role]].filter(Boolean).join('/');

  if (u.kind === 'none') return { kind: 'text', text: helpText(c.pg, c.role) };
  if (u.kind === 'match') {
    const m = u.match;
    if (!m.allowed) return text('Only the owner can do this.');
    if (m.item === 'find_resident')
      return { kind: 'answer', item: m.item, tenancyId: m.person?.id ?? null, room: m.room };
    if (m.item in SOON) return soon(m.item as keyof typeof SOON);
    return { kind: 'answer', item: m.item as AnswerItem, tenancyId: null, room: null };
  }
  function soon(item: keyof typeof SOON): Plan {
    return text(
      `${SOON[item].label} is coming to WhatsApp soon. Nothing was saved. For now, use the web: ${link(item)}`,
    );
  }

  const [first] = u.options;
  // Two people for the same action: nothing to choose yet.
  if (first && first.item in SOON && u.options.every((o) => o.item === first.item))
    return soon(first.item as keyof typeof SOON);
  const names = shortNames(
    u.options.map((o) => (o.item === 'find_resident' && o.person ? o.person.name : '')),
  );
  return text(
    [
      'Did you mean:',
      ...u.options.map((o, i) => {
        if (o.item in SOON) {
          const item = o.item as keyof typeof SOON;
          if (!o.allowed) return `• ${SOON[item].label}: only the owner can do this`;
          return `• ${SOON[item].label}: on the web for now, ${link(item)}`;
        }
        const label =
          o.item !== 'find_resident'
            ? MENU_TEXT[o.item as keyof typeof MENU_TEXT].label
            : o.person
              ? `${names[i]}${o.person.room ? ` · ${o.person.room}` : ''}`
              : `Room ${o.room}`;
        return `• ${label}: type _${whatToType(o, c.people)}_`;
      }),
    ].join('\n'),
  );
}

const MENU_TEXT = {
  today: { label: 'Today', type: 'today' },
  rent_due: { label: 'Rent due', type: 'rent due' },
  empty_beds: { label: 'Empty beds', type: 'empty beds' },
  complaints: { label: 'Complaints', type: 'complaints' },
  cash_with_warden: { label: 'Cash with warden', type: 'cash with warden' },
} as const;

/** Words that mean exactly this one thing when typed. */
export function whatToType(o: Match, pg: PgPeople): string {
  if (o.item !== 'find_resident')
    return MENU_TEXT[o.item as keyof typeof MENU_TEXT]?.type ?? o.item;
  if (!o.person) return `room ${o.room}`.replace(/^room room /i, 'room ');
  const p: Person = o.person;
  const same = pg.people.filter(
    (x) => x.id !== p.id && x.room === p.room && firstName(x.name) === firstName(p.name),
  );
  const name = same.length > 0 || firstName(p.name).length < 2 ? p.name : firstName(p.name);
  return (p.room ? `${name} ${p.room}` : p.name).toLowerCase();
}
