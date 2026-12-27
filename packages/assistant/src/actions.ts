import { formatINR, type Paise } from '@dwelldesk/core';
import type { Match } from './match';
import { choiceReply, cut, LIMITS, withMenu, type MenuContext, type Reply } from './menu';

/**
 * The Confirm step. Spec: docs/specs/2026-12-26-wa-task-8-confirm/spec.md
 * Buttons carry the question's id and its PG's, never a name or an amount.
 */
export const confirmButton = (id: string, pgId: string) => `do:${id}@${pgId}`;
export const cancelButton = (id: string, pgId: string) => `no:${id}@${pgId}`;

const pickButton = (draft: string, tenancyId: string, pgId: string) =>
  `pick:${draft}:${tenancyId}@${pgId}`;
const fixedButton = (complaintId: string, pgId: string) => `fixed:${complaintId}@${pgId}`;

/** On the message about a new complaint. */
export const markButton = (complaintId: string, pgId: string) => `mark:${complaintId}@${pgId}`;
/** The resident's two answers to "is it working now?". The database reads these itself. */
export const residentTap = (answer: 'works' | 'notfixed', complaintId: string, pgId: string) =>
  `${answer}:${complaintId}@${pgId}`;

/** What the database kept, or why it didn't (`wa_ask_action`). */
export type Asked =
  | {
      status: 'asked';
      id: string;
      action: 'record_cash';
      name: string;
      room: string;
      amount: Paise;
      /** The same cash was already recorded that day. */
      repeated: boolean;
    }
  | {
      status: 'asked';
      id: string;
      action: 'complaint_fixed';
      note: string;
      room: string | null;
    }
  /** The amount is kept until they choose who paid. */
  | { status: 'draft'; id: string }
  | { status: 'too_much'; max: Paise }
  | { status: 'gone' | 'expired' | 'already_fixed' }
  /** The web's own message, such as "Only ₹5,500 is left on this bill". */
  | { status: 'refused'; reason: string };

/** What a tap did (`wa_run_action`). */
export type Ran =
  | {
      status: 'saved' | 'already_saved';
      action: 'record_cash';
      name: string;
      amount: Paise;
      /** A warden's entry waits for the owner. */
      waiting: boolean;
      /** When it was saved. */
      at: string;
    }
  | {
      status: 'saved' | 'already_saved';
      action: 'complaint_fixed';
      note: string;
      room: string | null;
      at: string;
    }
  | { status: 'cancelled' | 'was_cancelled' | 'expired' | 'stale' }
  /** The web's own message. */
  | { status: 'refused'; reason: string };

const first = (name: string) => name.trim().split(/\s+/u)[0] ?? '';
const head = (c: MenuContext, body: string) => `*${c.pg}*\n${body}`;
const NOTHING = 'Nothing was saved.';

/** "geyser not working, room 204". Notes can be long, so only the start. */
const complaint = (x: { note: string; room: string | null }) =>
  `“${cut(x.note, 100)}”${x.room ? `, room ${x.room}` : ''}`;

/** `picked`: they chose between people, so the full name says which one. */
export function askReply(a: Asked, c: MenuContext, site: string, picked = false): Reply {
  const buttons = (id: string) => [
    { id: confirmButton(id, c.pgId), title: 'Confirm' },
    { id: cancelButton(id, c.pgId), title: 'Cancel' },
  ];
  switch (a.status) {
    case 'draft':
    case 'expired':
      return withMenu(head(c, `This button has expired. ${NOTHING} Type it again.`), c);
    case 'already_fixed':
      return withMenu(head(c, 'It’s already marked fixed. Nothing changed.'), c);
    case 'gone':
      return withMenu(head(c, `Not found. It may have changed since. ${NOTHING}`), c);
    case 'refused':
      return withMenu(head(c, `${a.reason.replace(/[.\s]*$/u, '')}. ${NOTHING}`), c);
    case 'too_much':
      return withMenu(
        head(
          c,
          `Record more than ${formatINR(a.max)} on the web: ${site}/${c.role}/${c.role === 'owner' ? 'rent' : 'cash'}. ${NOTHING}`,
        ),
        c,
      );
    case 'asked': {
      if (a.action === 'complaint_fixed')
        return { text: head(c, `Mark ${complaint(a)}, as fixed?`), buttons: buttons(a.id) };
      const cash = `${formatINR(a.amount)} cash from ${picked ? a.name : first(a.name)}`;
      const repeat = a.repeated ? `\n${cash} was already recorded today. Is this another one?` : '';
      return {
        text: head(c, `Record ${cash}, room ${a.room}?${repeat}`),
        buttons: buttons(a.id),
      };
    }
  }
}

/** Cash that fits more than one person, or a name typed one letter off. */
export const whoReply = (
  options: readonly Match[],
  amount: Paise,
  draft: string,
  c: MenuContext,
): Reply =>
  choiceReply(options, c, {
    lead: `${formatINR(amount)} cash.`,
    button: (o) => pickButton(draft, 'person' in o && o.person ? o.person.id : '', c.pgId),
  });

/** Open complaints, oldest first, at most 10 (`wa_open_complaints`). */
export interface OpenComplaints {
  count: number;
  rows: { id: string; note: string; room: string | null }[];
}
/** None, or several to choose from. With just one, ask about it instead. */
export function fixedReply(o: OpenComplaints, room: string | null, c: MenuContext): Reply {
  if (o.rows.length === 0)
    return withMenu(head(c, `No open complaints${room ? ` for room ${room}` : ''}.`), c);
  const more =
    o.count > o.rows.length ? ' The oldest are shown. You can also type _204 fixed_.' : '';
  return {
    text: head(c, `Which one is fixed?${more}`),
    list: {
      button: 'Choose',
      rows: o.rows.map((r) => ({
        id: fixedButton(r.id, c.pgId),
        title: cut(
          r.room ? `Room ${r.room}`.replace(/^Room room /i, 'Room ') : 'Moved out',
          LIMITS.rowTitle,
        ),
        description: cut(r.note, LIMITS.rowDescription),
      })),
    },
  };
}

const TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

export function ranReply(r: Ran, c: MenuContext): Reply {
  const say = (body: string) => withMenu(head(c, body), c);
  switch (r.status) {
    case 'saved': {
      if (r.action === 'complaint_fixed') return say(`Marked fixed: ${complaint(r)}.`);
      const what = `Saved: ${formatINR(r.amount)} cash from ${first(r.name)}.`;
      return say(r.waiting ? `${what} It now waits for the owner’s approval.` : what);
    }
    case 'already_saved':
      return say(
        `Already saved at ${TIME.format(new Date(r.at))}: ${r.action === 'complaint_fixed' ? `${complaint(r)} is fixed` : `${formatINR(r.amount)} cash from ${first(r.name)}`}. Nothing changed.`,
      );
    case 'cancelled':
      return say(`Cancelled. ${NOTHING}`);
    case 'was_cancelled':
      return say(`This was cancelled. ${NOTHING}`);
    case 'expired':
      return say(`This button has expired. ${NOTHING} Type it again.`);
    case 'stale':
      return say(`This button no longer works. ${NOTHING}`);
    case 'refused':
      return say(`${r.reason.replace(/[.\s]*$/u, '')}. ${NOTHING}`);
  }
}

/** For "yes", "haan" or "ok" while a question is open. */
export const tapReply = (c: MenuContext): Reply =>
  withMenu(head(c, 'Tap Confirm to save it. Typing doesn’t save anything.'), c);
