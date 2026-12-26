import { formatDate, formatINR, type LocalDate, type Paise } from '@dwelldesk/core';
import { cut, LIMITS, withMenu, type MenuContext, type Reply } from './menu';

/**
 * Approvals, for the owner. Spec: docs/specs/2026-12-26-wa-task-9-actions/spec.md
 * Nothing is approved by typing: every decision is a tap on one item's own button.
 */
export type ItemKind = 'payment' | 'handover' | 'resident';
export type BackReason = 'money' | 'amount' | 'tenant';
export type Decision = 'approve' | 'back' | 'flag';

interface ItemBase {
  id: string;
  state: 'waiting' | 'approved' | 'sent_back' | 'flagged';
  /** Who dealt with it; missing while it waits. */
  handled?: { by: string; me: boolean; at: string; channel: 'web' | 'whatsapp' } | undefined;
}
export type Item = ItemBase &
  (
    | {
        what: 'payment';
        name: string;
        room: string | null;
        amount: Paise;
        method: 'cash' | 'upi' | 'deposit';
        upi_ref: string | null;
        paid_on: LocalDate;
        /** Who wrote it down; null when the resident sent it. */
        by: string | null;
      }
    | {
        what: 'handover';
        by: string;
        handed_on: LocalDate;
        count: number;
        amount: Paise;
        /** At most 10. */
        rows: { name: string; amount: Paise }[];
      }
    | {
        what: 'resident';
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
  );

/** `wa_approvals`. */
export type Waiting =
  | { status: 'not_owner' }
  | { status: 'ok'; count: number; more: boolean; notices: number; rows: Item[] };
/** `wa_approval`. */
export type Seen = { status: 'not_owner' } | { status: 'stale' } | { status: 'ok'; item: Item };
/** `wa_decide`. The item is as it was before. */
export type Decided =
  | { status: 'not_owner' | 'stale' }
  | { status: 'handled'; item: Item }
  | { status: 'done'; decision: Decision; reason: string | null; item: Item }
  /** The web's own message. */
  | { status: 'refused'; reason: string };

export const seeButton = (what: ItemKind, id: string, pgId: string) => `see:${what}:${id}@${pgId}`;
export const decideButton = (d: 'approve' | 'flag', what: ItemKind, id: string, pgId: string) =>
  `${d}:${what}:${id}@${pgId}`;
/** Without a reason it asks for one. */
export const backButton = (
  id: string,
  pgId: string,
  reason?: BackReason,
  /** A handover is sent back on the web, entry by entry: its button says so. */
  what: 'payment' | 'handover' = 'payment',
) => `back${reason ? `-${reason}` : ''}:${what}:${id}@${pgId}`;
export const approvalsPage = (page: number, pgId: string) => `approvals:${page}@${pgId}`;

const REASONS: Record<BackReason, string> = {
  money: 'Money not received',
  amount: 'Amount is wrong',
  tenant: 'Wrong tenant',
};
const METHODS = { cash: 'Cash', upi: 'UPI', deposit: 'From deposit' };
const STATES = {
  waiting: 'Waiting',
  approved: 'Approved',
  sent_back: 'Sent back',
  flagged: 'Flagged',
};

const first = (name: string) => name.trim().split(/\s+/u)[0] ?? '';
const inRoom = (room: string | null, before: string) => (room ? `${before}${room}` : '');
const entries = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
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

/** One item in a few words: "₹6,000 cash from Rahul, room 204". */
function named(i: Item): string {
  switch (i.what) {
    case 'payment':
      return `${formatINR(i.amount)} ${i.method === 'upi' ? 'UPI' : METHODS[i.method].toLowerCase()} from ${i.name}${inRoom(i.room, ', room ')}`;
    case 'handover':
      return `${formatINR(i.amount)} cash handed over by ${first(i.by)}, ${entries(i.count)}`;
    case 'resident':
      return `${i.name}${inRoom(i.room, ', room ')}, ${formatINR(i.rent)} a month`;
  }
}

function row(i: Item, pgId: string) {
  // The end of the title (a room, a name) gives way before the amount.
  const [title, below] =
    i.what === 'payment'
      ? [
          `${formatINR(i.amount)} · ${first(i.name)}`,
          `${METHODS[i.method]}${inRoom(i.room, ' · room ')} · ${formatDate(i.paid_on)}${i.by ? ` · from ${first(i.by)}` : ''}`,
        ]
      : i.what === 'handover'
        ? [
            `${formatINR(i.amount)} · ${first(i.by)}`,
            `Cash handed over · ${entries(i.count)} · ${formatDate(i.handed_on)}`,
          ]
        : [
            first(i.name) || 'New resident',
            `New resident${inRoom(i.room, ' · room ')} · ${formatINR(i.rent)} a month`,
          ];
  return {
    id: seeButton(i.what, i.id, pgId),
    title: cut(title, LIMITS.rowTitle),
    description: cut(below, LIMITS.rowDescription),
  };
}

export function waitingReply(w: Waiting, page: number, c: MenuContext, site: string): Reply {
  if (w.status === 'not_owner') return only(c);
  const notices = w.notices
    ? [
        `${w.notices} ${w.notices === 1 ? 'notice' : 'notices'} to confirm on the web: ${site}/owner`,
      ]
    : [];
  if (w.count === 0 || w.rows.length === 0) {
    const body =
      w.count === 0 ? 'Nothing is waiting for your approval.' : 'Nothing more is waiting here.';
    return withMenu([`*${c.pg}* · Approvals`, body, ...notices].join('\n'), c);
  }
  return {
    text: [`*${c.pg}* · Approvals`, `${w.count} waiting. Tap one to see it.`, ...notices].join(
      '\n',
    ),
    list: {
      button: 'Choose',
      rows: [
        ...w.rows.slice(0, LIMITS.rows - 1).map((i) => row(i, c.pgId)),
        ...(w.more ? [{ id: approvalsPage(page + 1, c.pgId), title: 'More' }] : []),
      ],
    },
  };
}

function details(i: Item, site: string): string[] {
  switch (i.what) {
    case 'payment':
      return [
        `*${formatINR(i.amount)}* from ${i.name}${inRoom(i.room, ', room ')}`,
        `${METHODS[i.method]}, ${formatDate(i.paid_on)}`,
        ...(i.upi_ref ? [`UPI reference: ${i.upi_ref}`] : []),
        i.by ? `Entered by ${first(i.by)}` : 'Sent by the resident',
      ];
    case 'handover':
      return [
        `*${formatINR(i.amount)}* cash from ${first(i.by)}`,
        `${entries(i.count)}, handed over ${formatDate(i.handed_on)}`,
        ...i.rows.map((r) => `• ${cut(r.name, 40)}: ${formatINR(r.amount)}`),
        ...(i.count > i.rows.length ? [`and ${i.count - i.rows.length} more`] : []),
        ...(i.state === 'waiting'
          ? [`To send back only some, use the web: ${site}/owner/rent#handovers`]
          : []),
      ];
    case 'resident':
      return [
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
  }
}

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
      ...(i.what === 'payment' ? [{ id: backButton(i.id, c.pgId), title: 'Send back' }] : []),
      ...(i.what === 'resident' && i.state === 'waiting'
        ? [{ id: decideButton('flag', i.what, i.id, c.pgId), title: 'Flag' }]
        : []),
    ],
  };
}

/** After "Send back": why? Tapping a reason does it. */
export function whyReply(s: Seen, c: MenuContext, site: string): Reply {
  if (s.status !== 'ok' || s.item.state !== 'waiting' || s.item.what !== 'payment')
    return itemReply(s, c, site);
  const { id } = s.item;
  return {
    text: `*${c.pg}*\nSend back ${named(s.item)}. Why?`,
    buttons: (Object.keys(REASONS) as BackReason[]).map((r) => ({
      id: backButton(id, c.pgId, r),
      title: REASONS[r],
    })),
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
      if (d.decision === 'back')
        return say(`Sent back: ${named(d.item)}.\nReason: ${d.reason ?? ''}`);
      const i = d.item;
      const asked = i.what === 'resident' && i.by ? first(i.by) : null;
      const rent =
        i.what === 'resident' && i.standard && i.standard !== i.rent
          ? ` Bills use your standard rent, ${formatINR(i.standard)}.`
          : '';
      return say(
        `Flagged: ${named(i)}. They are not approved.${rent} ${asked ? `Speak to ${asked} about it.` : 'You can approve them later on the web.'}`,
      );
    }
  }
}
