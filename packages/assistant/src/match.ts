import type { Paise } from '@dwelldesk/core';
import type { BackReason, Decision, ItemKind } from './approvals';
import { oneLetterOff, readChunks, roomKey, tidy, type Chunk } from './read';
import {
  CHANGE_PG_WORDS,
  MENU_ITEMS,
  MENU_WORDS,
  OWNER_ONLY,
  WORDS,
  YES_WORDS,
  type Meaning,
  type MenuItem,
} from './words';

/** Spec: docs/specs/2026-12-26-wa-task-5-matching/spec.md */

export interface Person {
  /** Tenancy id. */
  id: string;
  name: string;
  room: string | null;
}
/** Who and what is at the PG the sender is using now. */
export interface PgPeople {
  people: readonly Person[];
  rooms: readonly string[];
  /** The warden chosen for WhatsApp. */
  warden: string | null;
}
export const NOBODY: PgPeople = { people: [], rooms: [], warden: null };

export type Match = {
  /** False: the item is not for this person. The database checks access itself as well. */
  allowed: boolean;
  /** A name or word was corrected by one letter; say what was understood. */
  near: boolean;
} & (
  | { item: 'today' | 'rent_due' | 'empty_beds' | 'complaints' | 'cash_with_warden' | 'approvals' }
  /** One person, or everyone in a room. */
  | { item: 'find_resident'; person: Person | null; room: string | null }
  /** Null: not said, so ask. */
  | { item: 'record_cash'; amount: Paise | null; person: Person | null; room: string | null }
  | { item: 'complaint_fixed'; room: string | null }
);
export type Understood =
  | { kind: 'match'; match: Match }
  /**
   * Two or more things fit, or one person whose name was typed slightly differently (Deepak is
   * not Deepa): show buttons, and do nothing until one is tapped.
   */
  | { kind: 'choice'; options: Match[] }
  /** The menu itself, or the list of their PGs. */
  | { kind: 'menu' }
  | { kind: 'change_pg'; page: number }
  /** Tapped one of their PGs. */
  | { kind: 'changed' }
  /** "Find resident" in the menu: a name or room comes next. */
  | { kind: 'ask_who' }
  /** A button for a resident or room that is no longer there. */
  | { kind: 'gone' }
  /** Tapped Confirm or Cancel under a question. */
  | { kind: 'confirm'; id: string; yes: boolean }
  /** Tapped a person for cash whose amount the database keeps (`wa_ask_action`). */
  | { kind: 'pick'; draft: string; tenancyId: string }
  /** Tapped one of several open complaints. */
  | { kind: 'fixed'; complaintId: string }
  /** "Mark fixed" on the message about a new complaint: no question first. */
  | { kind: 'mark'; complaintId: string }
  /** Approvals: a page of the list, one item, "Send back", or a decision. */
  | { kind: 'approvals'; page: number }
  | { kind: 'see'; what: ItemKind; id: string }
  | { kind: 'why'; what: ItemKind; id: string }
  | {
      kind: 'decide';
      what: ItemKind;
      id: string;
      decision: Decision;
      reason: BackReason | null;
    }
  /** Typed "yes" instead of tapping. */
  | { kind: 'yes' }
  | { kind: 'none' };
export type Role = 'owner' | 'warden';

const NONE: Understood = { kind: 'none' };
const MAX_CHUNKS = 15;
const MAX_READINGS = 3000;
const NEAR_LETTERS = 5;

// ---------------------------------------------------------------------------
// The word list, ready to look up
// ---------------------------------------------------------------------------
const PHRASES = new Map<string, Meaning[]>();
const LIST_WORDS = new Set<string>();
let longestPhrase = 1;
for (const [meaning, phrases] of Object.entries(WORDS) as [Meaning, readonly string[]][]) {
  for (const phrase of phrases) {
    const key = tidy(phrase);
    PHRASES.set(key, [...(PHRASES.get(key) ?? []), meaning]);
    const words = key.split(' ');
    words.forEach((w) => LIST_WORDS.add(w));
    longestPhrase = Math.max(longestPhrase, words.length);
  }
}
const ROOM_WORDS = new Set(['room', 'rooms', 'kamra', 'kamre', 'number', 'कमरा']);

const nameWords = (name: string): string[] =>
  tidy(name)
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);

/** "menu", "change pg" or "yes", and nothing else. */
function wholeMessage(message: string): Understood | null {
  const text = (tidy(message).match(/[\p{L}\p{M}\d]+/gu) ?? []).join(' ');
  if (MENU_WORDS.includes(text)) return { kind: 'menu' };
  if (YES_WORDS.includes(text)) return { kind: 'yes' };
  return CHANGE_PG_WORDS.includes(text) ? { kind: 'change_pg', page: 1 } : null;
}

/**
 * True when a message has something other than listed words, so matching needs the PG's names
 * and rooms. Saves fetching them for "hi" or "baaki".
 */
export function needsPeople(message: string): boolean {
  if (wholeMessage(message)) return false;
  return readChunks(message).chunks.some((c) => c.kind !== 'word' || !LIST_WORDS.has(c.text));
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------
/** The buttons that need the PG's names and rooms to be understood. */
export const buttonNeedsPeople = (id: string): boolean => /^(resident|room):/.test(id);

/** A tap on one of our own buttons. The database has already read the PG at its end. */
export function matchButton(id: string, role: Role, pg: PgPeople): Understood {
  if (/^pg:./.test(id)) return { kind: 'changed' };
  const page = /^pgs:([1-9]\d{0,3})$/.exec(id)?.[1];
  if (page) return { kind: 'change_pg', page: Number(page) };
  const [, answer, question] = /^(do|no):([0-9a-f-]{36})@[^@]+$/.exec(id) ?? [];
  if (answer) return { kind: 'confirm', id: question!, yes: answer === 'do' };
  const action = actionButton(id);
  if (action) return action;
  const [, kind, value] = /^(menu|resident|room):(.+)@[^@]+$/.exec(id) ?? [];
  if (kind === 'menu') {
    if (value === 'change_pg') return { kind: 'change_pg', page: 1 };
    const item = MENU_ITEMS.find((m) => m === value);
    if (!item) return NONE;
    if (item === 'find_resident') return { kind: 'ask_who' };
    const base = { allowed: allowed(item, role), near: false };
    if (item === 'record_cash')
      return { kind: 'match', match: { ...base, item, amount: null, person: null, room: null } };
    if (item === 'complaint_fixed') return { kind: 'match', match: { ...base, item, room: null } };
    return { kind: 'match', match: { ...base, item } };
  }
  const found = { item: 'find_resident', allowed: true, near: false } as const;
  if (kind === 'room' && pg.rooms.includes(value!))
    return { kind: 'match', match: { ...found, person: null, room: value! } };
  const person = kind === 'resident' && pg.people.find((p) => p.id === value);
  if (person) return { kind: 'match', match: { ...found, person, room: person.room } };
  // It was there when the button was sent.
  return kind ? { kind: 'gone' } : NONE;
}

const UUID = '([0-9a-f-]{36})';
const PICK = new RegExp(`^pick:${UUID}:${UUID}@[^@]+$`);
const FIXED = new RegExp(`^fixed:${UUID}@[^@]+$`);
const MARK = new RegExp(`^mark:${UUID}@[^@]+$`);
const ITEM = new RegExp(`^(see|approve):(payment|handover|resident):${UUID}@[^@]+$`);
const BACK = new RegExp(`^back(?:-(money|amount|tenant))?:(payment):${UUID}@[^@]+$`);
const BACK_HANDOVER = new RegExp(`^back:handover:${UUID}@[^@]+$`);
const FLAG = new RegExp(`^flag:(resident):${UUID}@[^@]+$`);

function actionButton(id: string): Understood | null {
  const pick = PICK.exec(id);
  if (pick) return { kind: 'pick', draft: pick[1]!, tenancyId: pick[2]! };
  const fixed = FIXED.exec(id);
  if (fixed) return { kind: 'fixed', complaintId: fixed[1]! };
  const mark = MARK.exec(id);
  if (mark) return { kind: 'mark', complaintId: mark[1]! };
  const page = /^approvals:([1-9]\d{0,2})@[^@]+$/.exec(id)?.[1];
  if (page) return { kind: 'approvals', page: Number(page) };
  const item = ITEM.exec(id);
  if (item) {
    const about = { what: item[2] as ItemKind, id: item[3]! };
    return item[1] === 'see'
      ? { kind: 'see', ...about }
      : { kind: 'decide', ...about, decision: 'approve', reason: null };
  }
  const handover = BACK_HANDOVER.exec(id);
  if (handover) return { kind: 'why', what: 'handover', id: handover[1]! };
  const back = BACK.exec(id);
  if (back) {
    const about = { what: 'payment', id: back[3]! } as const;
    const reason = back[1] as BackReason | undefined;
    return reason
      ? { kind: 'decide', ...about, decision: 'back', reason }
      : { kind: 'why', ...about };
  }
  const flag = FLAG.exec(id);
  return flag
    ? { kind: 'decide', what: 'resident', id: flag[2]!, decision: 'flag', reason: null }
    : null;
}
const allowed = (item: MenuItem, role: Role) => role === 'owner' || !OWNER_ONLY.has(item);

// ---------------------------------------------------------------------------
// Typed text
// ---------------------------------------------------------------------------

/** One way to explain every word of a message. */
interface Reading {
  meanings: Set<Meaning>;
  amounts: Paise[];
  rooms: Set<string>;
  /** People who have every name word typed; null when no name was typed. */
  people: readonly Person[] | null;
  /** A name was corrected by one letter. */
  nearName: boolean;
  /** False when only an initial was typed: "K" alone is nobody. */
  named: boolean;
  near: number;
}

/** What a typed message means at this PG. Never guesses: in doubt, `none`. */
export function matchText(message: string, role: Role, pg: PgPeople): Understood {
  const whole = wholeMessage(message);
  if (whole) return whole;
  const { chunks, asks } = readChunks(message);
  if (chunks.length === 0 || chunks.length > MAX_CHUNKS) return NONE;
  if (chunks.some((c) => c.kind === 'bad')) return NONE;

  const found = readings(chunks, pg);
  if (!found) return NONE;
  // Exact readings beat corrected ones.
  let best = Infinity;
  let nearName = false;
  const options = new Map<string, Match>();
  for (const r of found.sort((a, b) => a.near - b.near)) {
    if (r.near > best) break;
    if (asks) r.meanings.add('ask');
    for (const o of meaningOf(r, pg)) {
      best = r.near;
      nearName ||= r.nearName;
      const match = { ...o, allowed: allowed(o.item, role), near: r.near > 0 } as Match;
      options.set(optionKey(match), match);
    }
  }
  // "cash 6000 mark" is about Mark, not a filler word with the name missing.
  const values = [...options.values()];
  const someone = values.some((o) => o.item === 'record_cash' && o.person);
  const all = values.filter((o) => !(someone && o.item === 'record_cash' && !o.person));
  if (all.length === 0) return NONE;
  return all.length === 1 && !nearName
    ? { kind: 'match', match: all[0]! }
    : { kind: 'choice', options: all };
}

const optionKey = (m: Match): string =>
  JSON.stringify([
    m.item,
    'person' in m ? (m.person?.id ?? null) : null,
    'room' in m ? m.room : null,
    'amount' in m ? m.amount : null,
  ]);

/** Every way to explain the whole message, or null when there are too many to be sure. */
function readings(chunks: readonly Chunk[], pg: PgPeople): Reading[] | null {
  const rooms = new Map<string, string>();
  for (const name of pg.rooms) {
    const key = roomKey(name);
    rooms.set(key, name);
    rooms.set(key.replace(/^room (?=.)/, ''), name);
  }
  const names = pg.people.map((p) => ({ person: p, words: new Set(nameWords(p.name)) }));
  const warden = new Set(nameWords(pg.warden ?? ''));
  const known = new Set(LIST_WORDS);
  names.forEach((n) => n.words.forEach((w) => known.add(w)));
  warden.forEach((w) => known.add(w));
  const roomParts = new Set([...rooms.keys()].flatMap((k) => k.split(' ')));

  // The word as typed, or, if nobody knows it, the known words one letter away.
  const spellings = chunks.map((c) => {
    if (c.kind !== 'word') return [];
    const isKnown =
      known.has(c.text) ||
      roomKey(c.text)
        .split(' ')
        .some((w) => roomParts.has(w));
    if (isKnown || (c.text.match(/\p{L}/gu) ?? []).length < NEAR_LETTERS - 1 || /\d/.test(c.text))
      return [{ text: c.text, near: 0 }];
    return [...known]
      .filter((w) => (w.match(/\p{L}/gu) ?? []).length >= NEAR_LETTERS && oneLetterOff(c.text, w))
      .map((text) => ({ text, near: 1 }));
  });

  const out: Reading[] = [];
  let tooMany = false;
  const walk = (at: number, r: Reading): void => {
    if (tooMany) return;
    if (at === chunks.length) {
      out.push(r);
      tooMany = out.length > MAX_READINGS;
      return;
    }
    const chunk = chunks[at]!;

    // A room, which may be typed in pieces: "room A 101".
    for (let end = Math.min(at + 4, chunks.length); end > at; end--) {
      const part = chunks.slice(at, end);
      if (
        part.some((c) => c.kind === 'bad' || (c.kind === 'number' && c.sure && !/k$/.test(c.text)))
      )
        continue;
      const key = part.map((c) => roomKey((c as { text: string }).text)).join(' ');
      const room = rooms.get(key) ?? rooms.get(key.replace(/^room (?:no |number )?(?=.)/, ''));
      if (room !== undefined) walk(end, { ...r, rooms: new Set(r.rooms).add(room) });
    }

    if (chunk.kind === 'number') {
      // A number that is a room is never taken as money unless it is written as money.
      const before = chunks[at - 1];
      const calledRoom =
        before?.kind === 'word' && (ROOM_WORDS.has(before.text) || before.text === 'no');
      const isRoom =
        ((!chunk.sure || /^\d+k$/.test(chunk.text)) && rooms.has(roomKey(chunk.text))) ||
        (chunk.parts.length > 1 && chunk.parts.every((p) => rooms.has(p)));
      if (chunk.amount !== null && !calledRoom && !isRoom)
        walk(at + 1, { ...r, amounts: [...r.amounts, chunk.amount] });
      return;
    }
    if (chunk.kind === 'bad') return;

    // Listed words, the longest phrase first: "kisne nahi diya", not "diya".
    phrase: for (let end = Math.min(at + longestPhrase, chunks.length); end > at; end--) {
      let texts = [{ text: '', near: 0 }];
      for (const s of spellings.slice(at, end)) {
        texts = texts.flatMap((t) =>
          s.map((w) => ({ text: t.text ? `${t.text} ${w.text}` : w.text, near: t.near + w.near })),
        );
      }
      const hits = texts.filter((t) => PHRASES.has(t.text));
      for (const t of hits) {
        for (const m of PHRASES.get(t.text)!)
          walk(end, { ...r, near: r.near + t.near, meanings: new Set(r.meanings).add(m) });
      }
      if (hits.length > 0) break phrase;
    }

    for (const s of spellings[at]!) {
      const near = r.near + s.near;
      const has = names.filter((n) => n.words.has(s.text)).map((n) => n.person);
      const both = r.people ? r.people.filter((p) => has.includes(p)) : has;
      if (both.length > 0)
        walk(at + 1, {
          ...r,
          near,
          people: both,
          named: r.named || s.text.length > 1,
          nearName: r.nearName || s.near > 0,
        });
      if (warden.has(s.text) && s.text.length > 1)
        walk(at + 1, { ...r, near, meanings: new Set(r.meanings).add('warden') });
    }
  };
  walk(0, {
    meanings: new Set(),
    amounts: [],
    rooms: new Set(),
    people: null,
    named: false,
    nearName: false,
    near: 0,
  });
  return tooMany ? null : out;
}

type Option = Match extends infer M
  ? M extends Match
    ? Omit<M, 'allowed' | 'near'>
    : never
  : never;

/** The menu items one reading fits. Empty: explained, but it means nothing we do. */
function meaningOf(r: Reading, pg: PgPeople): Option[] {
  const has = (m: Meaning) => r.meanings.has(m);
  if (has('never') || (r.people && !r.named)) return [];
  const menu = (['today', 'rent_due', 'empty_beds', 'complaints', 'approvals'] as const).filter(
    has,
  );
  const rooms = [...r.rooms];
  const named = r.people !== null || rooms.length > 0;

  // "204 fixed". A question or a request ("204 theek karo") doesn't say it is done.
  if (has('fixed')) {
    const only =
      !has('ask') && !has('request') && !has('hand_over') && !has('warden') && !has('held_by');
    const plain = !has('cash') && !has('cash_held') && !has('held_by_me');
    if (!only || !plain || r.amounts.length > 0 || r.people || rooms.length > 1) return [];
    if (menu.some((m) => m !== 'complaints')) return [];
    if (rooms.length === 0 && !has('complaints')) return [];
    return [{ item: 'complaint_fixed', room: rooms[0] ?? null }];
  }

  const held = has('cash_held') || has('held_by_me') || has('warden');
  if (has('cash') || has('cash_held')) {
    if (held || has('held_by')) {
      // "cash with rahul" makes sense only for the warden.
      if (!held || r.amounts.length > 0 || named || menu.length > 0) return [];
      return [{ item: 'cash_with_warden' }];
    }
    if (menu.length > 0) {
      if (r.amounts.length > 0 || named) return [];
      return [...menu.map((item) => ({ item })), ...cashAlone()];
    }
    if (r.amounts.length > 1 || (r.amounts.length === 1 && (has('ask') || has('hand_over'))))
      return [];
    if (r.amounts.length === 0 && !named) return cashAlone();
    const amount = r.amounts[0] ?? null;
    const who = whoFor(r, pg);
    if (who.length === 0)
      return [
        {
          item: 'record_cash',
          amount,
          person: null,
          room: rooms.length === 1 && !r.people ? rooms[0]! : null,
        },
      ];
    return who.map((person) => ({ item: 'record_cash', amount, person, room: person.room }));
  }
  if (r.amounts.length > 0 || held || has('held_by')) return [];

  const options: Option[] = menu.map((item) => ({ item }));
  if (named) {
    const who = r.people ? whoFor(r, pg) : [];
    if (r.people && rooms.length <= 1 && who.length > 0) {
      options.push(...who.map((person) => find(person, person.room)));
    } else {
      // A name and a room that don't go together, or several rooms: offer each.
      options.push(...(r.people ?? []).map((person) => find(person, person.room)));
      options.push(...rooms.map((room) => find(null, room)));
    }
  }
  if (options.length === 0 && has('greeting')) return [{ item: 'today' }];
  return options;
}
const find = (person: Person | null, room: string | null): Option => ({
  item: 'find_resident',
  person,
  room,
});
const cashAlone = (): Option[] => [
  { item: 'cash_with_warden' },
  { item: 'record_cash', amount: null, person: null, room: null },
];

/** The people a name and room point to. Empty when they don't go together. */
function whoFor(r: Reading, pg: PgPeople): readonly Person[] {
  if (r.rooms.size === 0) return r.people ?? [];
  if (r.rooms.size > 1) return r.people ?? [];
  return (r.people ?? pg.people).filter((p) => p.room !== null && r.rooms.has(p.room));
}
