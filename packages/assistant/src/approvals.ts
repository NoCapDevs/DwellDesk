import { formatDate, formatINR, type LocalDate, type Paise } from '@dwelldesk/core';
import { cut, LIMITS, withMenu, type MenuContext, type Reply } from './menu';

/**
 * New residents to approve, for the owner. Payments are decided on the web, where the screenshot is
 * (docs/specs/2026-12-27-rent-proof). Spec: docs/specs/2026-12-26-wa-task-9-actions/spec.md
 * Nothing is approved by typing: every decision is a tap on one item's own button.
 */
export type ItemKind = 'resident';
export type Decision = 'approve' | 'flag';

interface ItemBase {
  id: string;
  state: 'waiting' | 'approved' | 'flagged';
  /** Who dealt with it; missing while it waits. */
  handled?: { by: string; me: boolean; at: string; channel: 'web' | 'whatsapp' } | undefined;
}
export interface Item extends ItemBase {
  what: ItemKind;
  name: string;
  room: string | null;
  tenancy_id: string;
  rent: Paise;
  standard: Paise | null;
  deposit: Paise | null;
  joining_on: LocalDate;
  /** Who made their joining link; null when it was this owner. */
  by: string | null;
}

/** `wa_approvals`. */
export type Waiting =
  | { status: 'not_owner' }
  | {
      status: 'ok';
      count: number;
      more: boolean;
      /** Payments to check, on the web. */
      payments: number;
      notices: number;
      rows: Item[];
    };
/** `wa_approval`. */
export type Seen = { status: 'not_owner' } | { status: 'stale' } | { status: 'ok'; item: Item };
/** `wa_decide`. The item is as it was before. */
export type Decided =
  | { status: 'not_owner' | 'stale' }
  | { status: 'handled'; item: Item }
  | { status: 'done'; decision: Decision; item: Item }
  /** The web's own message. */
  | { status: 'refused'; reason: string };

export const seeButton = (what: ItemKind, id: string, pgId: string) => `see:${what}:${id}@${pgId}`;
export const decideButton = (d: 'approve' | 'flag', what: ItemKind, id: string, pgId: string) =>
  `${d}:${what}:${id}@${pgId}`;
export const approvalsPage = (page: number, pgId: string) => `approvals:${page}@${pgId}`;

const STATES = {
  waiting: 'Waiting',
  approved: 'Approved',
  flagged: 'Flagged',
};

const first = (name: string) => name.trim().split(/\s+/u)[0] ?? '';
const inRoom = (room: string | null, before: string) => (room ? `${before}${room}` : '');
const only = (c: MenuContext) => withMenu(`*${c.pg}*\nOnly the owner can do this.`, c);
const stale = (c: MenuContext) =>
  withMenu(`*${c.pg}*\nThis button no longer works. Nothing changed.`, c);

const DAY = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
});
const TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
/** "Approved by Meera on the web, 26 Dec, 10:42 am" */
function handledLine(i: Item): string {
  const h = i.handled;
  if (!h) return STATES[i.state];
  const at = new Date(h.at);
  const where = h.channel === 'whatsapp' ? 'on WhatsApp' : 'on the web';
  return `${STATES[i.state]} by ${h.me ? 'you' : first(h.by)} ${where}, ${DAY.format(at)}, ${TIME.format(at)}`;
}

/** "Asha, room 204, ₹9,500 a month" */
const named = (i: Item) => `${i.name}${inRoom(i.room, ', room ')}, ${formatINR(i.rent)} a month`;

const row = (i: Item, pgId: string) => ({
  id: seeButton(i.what, i.id, pgId),
  title: cut(first(i.name) || 'New resident', LIMITS.rowTitle),
  description: cut(
    `New resident${inRoom(i.room, ' · room ')} · ${formatINR(i.rent)} a month`,
    LIMITS.rowDescription,
  ),
});

export function waitingReply(w: Waiting, page: number, c: MenuContext, site: string): Reply {
  if (w.status === 'not_owner') return only(c);
  const onWeb = [
    ...(w.payments ? [`${w.payments} ${w.payments === 1 ? 'payment' : 'payments'} to check`] : []),
    ...(w.notices ? [`${w.notices} ${w.notices === 1 ? 'notice' : 'notices'} to confirm`] : []),
  ];
  const web = onWeb.length > 0 ? [`${onWeb.join(' and ')} on the web: ${site}/owner`] : [];
  if (w.count === 0 || w.rows.length === 0) {
    const body =
      w.count > 0
        ? 'Nothing more is waiting here.'
        : web.length > 0
          ? 'No new residents are waiting.'
          : 'Nothing is waiting for your approval.';
    return withMenu([`*${c.pg}* · Approvals`, body, ...web].join('\n'), c);
  }
  return {
    text: [
      `*${c.pg}* · Approvals`,
      `${w.count} new ${w.count === 1 ? 'resident' : 'residents'} waiting. Tap one to see it.`,
      ...web,
    ].join('\n'),
    list: {
      button: 'Choose',
      rows: [
        ...w.rows.slice(0, LIMITS.rows - 1).map((i) => row(i, c.pgId)),
        ...(w.more ? [{ id: approvalsPage(page + 1, c.pgId), title: 'More' }] : []),
      ],
    },
  };
}

const details = (i: Item, site: string): string[] => [
  `*${i.name}*${inRoom(i.room, ', room ')}`,
  `Rent: ${formatINR(i.rent)} a month`,
  ...(i.standard === i.rent
    ? ['This is your standard rent']
    : [
        i.standard
          ? `Your standard rent: ${formatINR(i.standard)}`
          : 'No standard rent is set for this room',
      ]),
  `Deposit: ${i.deposit ? formatINR(i.deposit) : 'none'}`,
  `Moving in: ${formatDate(i.joining_on, true)}`,
  ...(i.by ? [`Joining link from ${first(i.by)}`] : []),
  `Their ID and details: ${site}/owner/approvals/${i.tenancy_id}`,
];

/** One item with its buttons, or who already dealt with it. */
export function itemReply(s: Seen, c: MenuContext, site: string): Reply {
  if (s.status === 'not_owner') return only(c);
  if (s.status === 'stale') return stale(c);
  const i = s.item;
  const open = i.state === 'waiting' || i.state === 'flagged';
  const text = [
    `*${c.pg}*`,
    ...details(i, site),
    ...(i.state === 'waiting' ? [] : [handledLine(i)]),
  ].join('\n');
  if (!open) return withMenu(text, c);
  return {
    text,
    buttons: [
      { id: decideButton('approve', i.what, i.id, c.pgId), title: 'Approve' },
      ...(i.state === 'waiting'
        ? [{ id: decideButton('flag', i.what, i.id, c.pgId), title: 'Flag' }]
        : []),
    ],
  };
}

export function decidedReply(d: Decided, c: MenuContext): Reply {
  const say = (body: string) => withMenu(`*${c.pg}*\n${body}`, c);
  switch (d.status) {
    case 'not_owner':
      return only(c);
    case 'stale':
      return stale(c);
    case 'refused':
      return say(`${d.reason.replace(/[.\s]*$/u, '')}. Nothing changed.`);
    case 'handled':
      return say(`${named(d.item)}\n${handledLine(d.item)}. Nothing changed.`);
    case 'done': {
      if (d.decision === 'approve') return say(`Approved: ${named(d.item)}.`);
      const i = d.item;
      const asked = i.by ? first(i.by) : null;
      const rent =
        i.standard && i.standard !== i.rent
          ? ` Bills use your standard rent, ${formatINR(i.standard)}.`
          : '';
      return say(
        `Flagged: ${named(i)}. They are not approved.${rent} ${asked ? `Speak to ${asked} about it.` : 'You can approve them later on the web.'}`,
      );
    }
  }
}
