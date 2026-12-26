import { formatINR, type Paise } from '@dwelldesk/core';
import { withMenu, type MenuContext, type Reply } from './menu';

/**
 * The Confirm step. Spec: docs/specs/2026-12-26-wa-task-8-confirm/spec.md
 * Buttons carry the question's id and its PG's, never a name or an amount.
 */
export const confirmButton = (id: string, pgId: string) => `do:${id}@${pgId}`;
export const cancelButton = (id: string, pgId: string) => `no:${id}@${pgId}`;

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
  | { status: 'too_much'; max: Paise }
  | { status: 'gone' };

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
  | { status: 'cancelled' | 'was_cancelled' | 'expired' | 'stale' }
  /** The web's own message. */
  | { status: 'refused'; reason: string };

const first = (name: string) => name.trim().split(/\s+/u)[0] ?? '';
const head = (c: MenuContext, body: string) => `*${c.pg}*\n${body}`;
const NOTHING = 'Nothing was saved.';

export function askReply(a: Asked, c: MenuContext, site: string): Reply {
  switch (a.status) {
    case 'gone':
      return withMenu(head(c, `Not found. They may have moved out. ${NOTHING}`), c);
    case 'too_much':
      return withMenu(
        head(
          c,
          `Record more than ${formatINR(a.max)} on the web: ${site}/${c.role}/${c.role === 'owner' ? 'rent' : 'cash'}. ${NOTHING}`,
        ),
        c,
      );
    case 'asked': {
      const cash = `${formatINR(a.amount)} cash from ${first(a.name)}`;
      const repeat = a.repeated ? `\n${cash} was already recorded today. Is this another one?` : '';
      return {
        text: head(c, `Record ${cash}, room ${a.room}?${repeat}`),
        buttons: [
          { id: confirmButton(a.id, c.pgId), title: 'Confirm' },
          { id: cancelButton(a.id, c.pgId), title: 'Cancel' },
        ],
      };
    }
  }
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
      const what = `Saved: ${formatINR(r.amount)} cash from ${first(r.name)}.`;
      return say(r.waiting ? `${what} It now waits for the owner’s approval.` : what);
    }
    case 'already_saved':
      return say(
        `Already saved at ${TIME.format(new Date(r.at))}: ${formatINR(r.amount)} cash from ${first(r.name)}. Nothing changed.`,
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
