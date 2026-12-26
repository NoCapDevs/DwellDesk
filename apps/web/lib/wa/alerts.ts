import { z } from 'zod';
import { backButton, cut, decideButton, markButton, residentTap } from '@dwelldesk/assistant';
import { formatDate, formatINR, localDate, type Paise } from '@dwelldesk/core';
import { TEMPLATES, type TemplateName } from './templates';

const text = z.string().min(1);
const paise = z.number().int().nonnegative();
const room = z.string().nullable();
const who = { pg: text, name: text, room };
const payment = { ...who, amount: paise };

/** `wa_params`, per template. A missing value is an error, so a wrong message is never sent. */
const params = {
  cash_approval: z.union([
    z.object({
      ...{ pg: text, by: text, amount: paise },
      ...{ handover: z.literal(true), count: z.number().int().positive() },
    }),
    z.object({ ...payment, by: text, method: z.enum(['cash', 'upi', 'deposit']) }),
  ]),
  proof_approval: z.object({ ...payment, upi_ref: text }),
  new_tenant: z.object({
    ...{ ...who, rent: paise, standard: paise.nullable(), deposit: paise.nullable() },
    date: z.iso.date(),
  }),
  complaint_late: z.object({ ...who, note: text }),
  complaint_new: z.object({ ...who, note: text }),
  cash_sent_back: z.object({ ...payment, reason: text }),
  rent_due: z.object({
    ...{ pg: text, name: text, amount: paise.positive() },
    ...{ month: z.iso.date(), date: z.iso.date() },
  }),
  payment_approved: z.object(payment),
  payment_sent_back: z.object({ ...payment, reason: text }),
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
const METHOD = { cash: 'cash', upi: 'UPI', deposit: 'from deposit' };

const values: { [K in TemplateName]: (p: Params[K]) => string[] } = {
  cash_approval: (p) =>
    'handover' in p
      ? [
          ...[clean(p.pg), first(p.by), `${inr(p.amount)} cash`],
          `${p.count} ${p.count === 1 ? 'resident' : 'residents'}`,
        ]
      : [clean(p.pg), first(p.by), `${inr(p.amount)} ${METHOD[p.method]}`, person(p)],
  proof_approval: (p) => [clean(p.pg), person(p), inr(p.amount), clean(p.upi_ref)],
  new_tenant: (p) => [
    ...[clean(p.pg), clean(p.name), inRoom(p.room), inr(p.rent)],
    p.standard === null ? 'not set' : inr(p.standard),
    p.deposit ? inr(p.deposit) : 'none',
    day(p.date),
  ],
  complaint_late: (p) => [inRoom(p.room), clean(p.pg), words(p.note)],
  complaint_new: (p) => [inRoom(p.room), clean(p.pg), words(p.note)],
  cash_sent_back: (p) => [inr(p.amount), person(p), clean(p.pg), words(p.reason)],
  rent_due: (p) => [first(p.name), month(p.month), clean(p.pg), inr(p.amount), day(p.date)],
  payment_approved: (p) => [first(p.name), inr(p.amount), clean(p.pg)],
  payment_sent_back: (p) => [first(p.name), inr(p.amount), clean(p.pg), words(p.reason)],
  complaint_fixed: (p) => [first(p.name), words(p.note)],
};

/** The ids behind the reply buttons, in the template's order. */
function replies(template: TemplateName, p: object, about: string, pgId: string): string[] {
  switch (template) {
    case 'cash_approval': {
      const what = 'handover' in p ? 'handover' : 'payment';
      return [decideButton('approve', what, about, pgId), backButton(about, pgId, undefined, what)];
    }
    case 'proof_approval':
      return [decideButton('approve', 'payment', about, pgId), backButton(about, pgId)];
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
  const buttons = replies(template, parsed.data, a.about, a.pg_id);
  if (TEMPLATES[template].buttons.some((b) => b.kind === 'view')) {
    if (!a.code) return null;
    buttons.push(a.code);
  }
  const fill = values[template] as (p: unknown) => string[];
  return { template, values: fill(parsed.data), buttons };
}
