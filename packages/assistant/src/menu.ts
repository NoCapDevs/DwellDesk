import type { Match, Role } from './match';
import { OWNER_ONLY, type MenuItem } from './words';
import { shortNames } from './answers';

/**
 * Menu, choices and the list of PGs. Spec: docs/specs/2026-12-26-wa-task-7-menu/spec.md
 * Button ids hold ids and room numbers only, and end with the PG they were sent for.
 */

/** Meta's limits. Its pages disagree on a list's text (4,096 or 1,024), so the lower one. */
export const LIMITS = {
  text: 1024,
  buttons: 3,
  buttonTitle: 20,
  rows: 10,
  rowTitle: 24,
  rowDescription: 72,
  /** Longest id a list row can have. */
  id: 200,
} as const;

export interface Reply {
  text: string;
  /** Up to 3, shown under the text. */
  buttons?: { id: string; title: string }[];
  /** Up to 10 lines, opened by one button. */
  list?: { button: string; rows: { id: string; title: string; description?: string }[] };
}

/** The PG a reply is about, and what its menu holds. */
export interface MenuContext {
  pg: string;
  pgId: string;
  role: Role;
  /** How many PGs they can choose from. */
  pgs: number;
}
export interface PgChoice {
  id: string;
  name: string;
  area: string | null;
  city: string;
}

export const menuButton = (item: MenuItem | 'change_pg', pgId: string) => `menu:${item}@${pgId}`;
export const residentButton = (id: string, pgId: string) => `resident:${id}@${pgId}`;
export const roomButton = (room: string, pgId: string) => `room:${room}@${pgId}`;
export const pgButton = (pgId: string) => `pg:${pgId}`;
const pgPage = (page: number) => `pgs:${page}`;

const LABELS: Record<MenuItem, string> = {
  today: 'Today',
  rent_due: 'Rent due',
  empty_beds: 'Empty beds',
  find_resident: 'Find resident',
  complaints: 'Complaints',
  cash_with_warden: 'Cash with warden',
  record_cash: 'Record cash',
  approvals: 'Approvals',
  complaint_fixed: 'Complaint fixed',
};
export const labelOf = (item: MenuItem, role: Role): string =>
  item === 'cash_with_warden' && role === 'warden' ? 'Your cash' : LABELS[item];

const IN_MENU = [
  'today',
  'rent_due',
  'empty_beds',
  'find_resident',
  'complaints',
  'cash_with_warden',
  'record_cash',
  'approvals',
  'complaint_fixed',
] as const satisfies readonly MenuItem[];

const clean = (s: string) => s.replace(/\s+/gu, ' ').trim();

/** Cut to `max` with "…", never through the middle of a letter. */
export function cut(text: string, max: number): string {
  const s = clean(text);
  if (s.length <= max) return s;
  let out = '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)) {
    if (out.length + segment.length > max - 1) break;
    out += segment;
  }
  return `${out.trimEnd()}…`;
}

/** The reply with the menu one tap away. Too long for that: plain text, never cut short. */
export function withMenu(text: string, c: MenuContext): Reply {
  if (text.length > LIMITS.text) return { text: `${text}\n\nType _menu_ for more.` };
  const rows = IN_MENU.filter((i) => c.role === 'owner' || !OWNER_ONLY.has(i)).map((item) => ({
    id: menuButton(item, c.pgId),
    title: labelOf(item, c.role),
  }));
  if (c.pgs > 1) rows.push({ id: menuButton('change_pg', c.pgId), title: 'Change PG' });
  return { text, list: { button: 'Menu', rows } };
}

/** "Which one?" with something to tap for each. */
export function choiceReply(
  options: readonly Match[],
  c: MenuContext,
  /** For an action: what comes first, and what a tap on someone means. */
  act?: { lead: string; button: (o: Match) => string },
): Reply {
  const shown = options.slice(0, LIMITS.rows);
  const short = shortNames(shown.map((o) => ('person' in o && o.person ? o.person.name : '')));
  const labels = shown.map((o, i) => label(o, short[i]!, c.role));
  // Same first name, initial and room: only the full name tells them apart.
  const items = shown.map((o, i) => {
    const same = labels.filter((l) => l.full === labels[i]!.full).length > 1;
    const l =
      same && 'person' in o && o.person ? label(o, clean(o.person.name), c.role) : labels[i]!;
    return { id: act ? act.button(o) : buttonFor(o, c.pgId), ...l };
  });
  const text = `*${c.pg}*\n${act ? `${act.lead} ` : ''}${
    options.length === 1
      ? 'Did you mean this?'
      : options.length > shown.length
        ? 'Which one? You can also type the full name.'
        : 'Which one?'
  }`;
  const fits = items.every((x) => x.full.length <= LIMITS.buttonTitle);
  const differ = new Set(items.map((x) => x.full.toLowerCase())).size === items.length;
  if (items.length <= LIMITS.buttons && fits && differ)
    return { text, buttons: items.map((x) => ({ id: x.id, title: x.full })) };
  return {
    text,
    list: {
      button: 'Choose',
      rows: items.map((x) => ({
        id: x.id,
        title: x.title,
        description: cut(x.full, LIMITS.rowDescription),
      })),
    },
  };
}

function label(o: Match, name: string, role: Role): { full: string; title: string } {
  const max = LIMITS.rowTitle;
  if ('person' in o && o.person) {
    // The room is never cut off; the name gives way.
    const room = o.person.room ? ` · ${clean(o.person.room)}` : '';
    const left = max - room.length;
    return {
      full: name + room,
      title: left >= 1 ? cut(name, left) + room : cut(room.slice(3), max),
    };
  }
  const full =
    o.item === 'find_resident'
      ? `Room ${o.room}`.replace(/^Room room /i, 'Room ')
      : labelOf(o.item, role);
  return { full, title: cut(full, max) };
}

function buttonFor(o: Match, pgId: string): string {
  if (o.item !== 'find_resident') return menuButton(o.item, pgId);
  return o.person ? residentButton(o.person.id, pgId) : roomButton(o.room ?? '', pgId);
}

/** "Which PG?" `heading`: what comes first, such as the current PG's name. */
export function pgListReply(all: readonly PgChoice[], page: number, heading: string): Reply {
  const perPage = LIMITS.rows - 1;
  const last = Math.max(0, Math.ceil((all.length - LIMITS.rows) / perPage));
  const at = Math.min(Math.max(page - 1, 0), last);
  const rest = all.slice(at * perPage);
  const more = rest.length > LIMITS.rows;
  return {
    text: `${heading}\nWhich PG?`,
    list: {
      button: 'Choose PG',
      rows: [
        ...rest.slice(0, more ? perPage : LIMITS.rows).map((p) => {
          const title = cut(p.name, LIMITS.rowTitle);
          const place = [p.area, p.city].filter(Boolean).join(', ');
          // Long names lose their end in the title, so there they come first below.
          const below = title.endsWith('…')
            ? `${cut(p.name, LIMITS.rowDescription - Math.min(place.length, 30) - 3)} · ${place}`
            : place;
          return { id: pgButton(p.id), title, description: cut(below, LIMITS.rowDescription) };
        }),
        ...(more ? [{ id: pgPage(at + 2), title: 'More PGs' }] : []),
      ],
    },
  };
}
