import { z } from 'zod';
import { formatDate, formatINR, localDate, type Paise } from '@dwelldesk/core';
import { categoryLabel } from '@/lib/complaint-categories';
import type { TemplateName } from './templates';

const text = z.string().min(1);
const paise = z.number().int().nonnegative();
const params = z.discriminatedUnion('template', [
  z.object({ template: z.literal('dd_payment_waiting'), pg: text, name: text, amount: paise }),
  z.object({
    template: z.literal('dd_cash_handover'),
    pg: text,
    count: z.number().int().positive(),
    amount: paise,
  }),
  z.object({ template: z.literal('dd_rate_waiting'), pg: text, name: text, amount: paise }),
  z.object({ template: z.literal('dd_notice_waiting'), pg: text, name: text, date: z.iso.date() }),
  z.object({ template: z.literal('dd_complaint_new'), pg: text, name: text, category: text }),
]);

/** Meta refuses line breaks, tabs and long runs of spaces in template values. */
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const inr = (p: number) => formatINR(p as Paise);

/** A queued alert → the template and its values, or null if it can't be sent as it is. */
export function alertMessage(
  template: string,
  raw: unknown,
): { template: TemplateName; values: string[] } | null {
  const parsed = params.safeParse({ ...(raw as object), template });
  if (!parsed.success) return null;
  const a = parsed.data;
  const values = (() => {
    switch (a.template) {
      case 'dd_payment_waiting':
        return [a.pg, inr(a.amount), a.name];
      case 'dd_cash_handover':
        return [a.pg, `${a.count} ${a.count === 1 ? 'payment' : 'payments'}`, inr(a.amount)];
      case 'dd_rate_waiting':
        return [a.pg, a.name, inr(a.amount)];
      case 'dd_notice_waiting':
        return [a.pg, a.name, formatDate(localDate(a.date), true)];
      case 'dd_complaint_new':
        return [a.pg, categoryLabel(a.category), a.name];
    }
  })();
  return { template: a.template, values: values.map(clean) };
}
