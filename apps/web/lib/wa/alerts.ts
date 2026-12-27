import { z } from 'zod';
import { cut, decideButton, markButton, residentTap } from '@dwelldesk/assistant';
import { formatDate, formatINR, formatPhone, localDate, type Paise } from '@dwelldesk/core';
import { billName, FLAG, FLAG_REASONS } from '@/lib/rent-words';
import { TEMPLATES, type TemplateName } from './templates';

const text = z.string().min(1);
const paise = z.number().int().nonnegative();
const room = z.string().nullable();
const who = { pg: text, name: text, room };
/** About one bill. */
const bill = {
  ...who,
  kind: z.enum(['rent', 'one_off', 'opening', 'deposit']),
  month: z.iso.date().nullable(),
  date: z.iso.date(),
  total: paise,
};

/** `wa_params`, per template. A missing value is an error, so a wrong message is never sent. */
const params = {
  payment_to_check: z.object(bill),
  cash_wrong: z.object(bill),
  flag_reply: z.object({ ...bill, by: text, note: text }),
  payment_flagged: z.object({ ...bill, reason: z.enum(FLAG_REASONS), note: z.string().nullable() }),
  cash_claimed: z.object(bill),
  bill_updated: z.object(bill),
  cash_to_confirm: z.object({ ...bill, by: text, amount: paise }),
  cash_rest_due: z.object({ ...bill, by: text, amount: paise, rest: paise.positive() }),
  payment_approved: z.object({ ...bill, amount: paise }),
  cash_approved: z.object({ ...bill, amount: paise, left: paise.positive() }),
  proof_again: z.object({ ...bill, note: text }),
  new_tenant: z.object({
    ...{ ...who, phone: text, rent: paise, standard: paise.nullable(), deposit: paise.nullable() },
    date: z.iso.date(),
  }),
  complaint_late: z.object({ ...who, note: text }),
  complaint_new: z.object({ ...who, note: text }),
  rent_due: z.object({
    ...{ pg: text, name: text, amount: paise.positive() },
    ...{ month: z.iso.date(), date: z.iso.date() },
    ...{ paid: paise, fee: paise, total: paise },
  }),
  complaint_fixed: z.object({ ...who, note: text }),
};
type Params = { [K in TemplateName]: z.infer<(typeof params)[K]> };

/** Meta refuses line breaks, tabs and long runs of spaces in template values. */
const clean = (s: string, max = 60) => cut(s.replace(/\s+/gu, ' ').trim(), max);
/** Something a person wrote: no web links or phone numbers, as our own number sends it. */
const LINK =
  /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|in|net|org|co|me|io|app|link|ly|info|xyz|shop|site|online)\b(?:\/\S*)?/giu;
const PHONE = /\+?\p{Nd}(?:[\s().-]*\p{Nd}){7,}/gu;
const words = (s: string) =>
  clean(s.replace(LINK, ' ').replace(PHONE, ' '), 100).replace(/[\s.,:;-]+$/u, '') || 'no details';

const inr = (p: number) => formatINR(p as Paise);
const first = (name: string) => clean(name.trim().split(/\s+/u)[0] ?? '', 40);
const person = (p: { name: string; room: string | null }) =>
  clean(p.name) + (p.room ? `, room ${clean(p.room, 20)}` : '');
const inRoom = (r: string | null) => (r ? clean(r, 20) : '–');
const day = (d: string) => formatDate(localDate(d));
const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' });
const month = (d: string) => MONTH.format(new Date(`${d}T00:00:00Z`));
const billOf = (b: { kind: z.infer<typeof bill.kind>; month: string | null; date: string }) =>
  billName({
    kind: b.kind,
    periodFrom: b.month ? localDate(b.month) : null,
    dueDate: localDate(b.date),
  }).replace(/^(Security|Earlier|Extra)/u, (w) => w.toLowerCase());
/** "Rent ₹9,500 + late fee ₹300. Total ₹9,800"; and what is left, when some is paid. */
const made = (p: { total: number; fee: number; paid: number; amount: number }) =>
  [
    p.fee > 0
      ? `Rent ${inr(p.total - p.fee)} + late fee ${inr(p.fee)}. Total ${inr(p.total)}`
      : `Rent ${inr(p.total)}`,
    ...(p.paid > 0 ? [`${inr(p.amount)} is left to pay`] : []),
  ].join('. ');
const phoneOf = (p: string) => {
  try {
    return formatPhone(p).replace(/^\+91\s*/u, '');
  } catch {
    return p;
  }
};

const values: { [K in TemplateName]: (p: Params[K]) => string[] } = {
  payment_to_check: (p) => [clean(p.pg), person(p), billOf(p), inr(p.total)],
  cash_wrong: (p) => [person(p), clean(p.pg), billOf(p)],
  flag_reply: (p) => [first(p.by), person(p), clean(p.pg), words(p.note)],
  payment_flagged: (p) => [
    ...[person(p), clean(p.pg), billOf(p)],
    p.reason === 'other' && p.note ? words(p.note) : FLAG[p.reason],
  ],
  cash_claimed: (p) => [person(p), clean(p.pg), billOf(p)],
  bill_updated: (p) => [first(p.name), billOf(p), clean(p.pg), inr(p.total)],
  cash_to_confirm: (p) => [first(p.name), first(p.by), inr(p.amount), billOf(p), clean(p.pg)],
  cash_rest_due: (p) => [
    ...[first(p.name), first(p.by), inr(p.amount), billOf(p), clean(p.pg), inr(p.rest)],
  ],
  payment_approved: (p) => [first(p.name), inr(p.amount), billOf(p), clean(p.pg)],
  cash_approved: (p) => [first(p.name), inr(p.amount), billOf(p), clean(p.pg), inr(p.left)],
  proof_again: (p) => [first(p.name), billOf(p), clean(p.pg), words(p.note)],
  new_tenant: (p) => [
    ...[clean(p.pg), clean(p.name), inRoom(p.room), day(p.date), inr(p.rent)],
    p.standard === null ? 'not set' : inr(p.standard),
    p.deposit ? inr(p.deposit) : 'none',
    phoneOf(p.phone),
  ],
  complaint_late: (p) => [inRoom(p.room), clean(p.pg), words(p.note)],
  complaint_new: (p) => [inRoom(p.room), clean(p.pg), words(p.note)],
  rent_due: (p) => [first(p.name), month(p.month), clean(p.pg), made(p), day(p.date)],
  complaint_fixed: (p) => [first(p.name), words(p.note)],
};

/** The ids behind the reply buttons, in the template's order. */
function replies(template: TemplateName, about: string, pgId: string): string[] {
  switch (template) {
    case 'new_tenant':
      return (['approve', 'flag'] as const).map((d) => decideButton(d, 'resident', about, pgId));
    case 'complaint_new':
      return [markButton(about, pgId)];
    case 'complaint_fixed':
      return [residentTap('works', about, pgId), residentTap('notfixed', about, pgId)];
    default:
      return [];
  }
}

export interface AlertMessage {
  template: TemplateName;
  values: string[];
  /** What each button carries, in the template's order: an id, or the code of the page. */
  buttons: string[];
}

/** A queued message (`wa_claim_alerts`) as Meta needs it, or null if it can't be sent as it is. */
export function alertMessage(a: {
  template: string;
  params: unknown;
  about: string;
  pg_id: string;
  code: string | null;
}): AlertMessage | null {
  if (!Object.hasOwn(TEMPLATES, a.template)) return null;
  const template = a.template as TemplateName;
  const parsed = params[template].safeParse(a.params);
  if (!parsed.success) return null;
  const buttons = replies(template, a.about, a.pg_id);
  if (TEMPLATES[template].buttons.some((b) => b.kind === 'view')) {
    if (!a.code) return null;
    buttons.push(a.code);
  }
  const fill = values[template] as (p: unknown) => string[];
  return { template, values: fill(parsed.data), buttons };
}
