import { cache } from 'react';
import { z } from 'zod';
import { localDate, type Paise } from '@dwelldesk/core';
import { BILL_STATES, FLAG_REASONS, type BillState, type SentPayment } from '@/lib/rent-words';
import type { Supabase } from '@/lib/supabase/server';

/**
 * What was sent for each bill and how it stands, as the owner and the warden see it. The database
 * works everything out. Spec: docs/specs/2026-12-27-rent-proof/spec.md
 */
const paise = z
  .number()
  .int()
  .transform((n) => n as Paise);
const day = z.string().transform(localDate);
const state = z.enum(BILL_STATES);

const bill = z
  .object({
    kind: z.enum(['rent', 'one_off', 'opening', 'deposit']),
    period_from: day.nullable(),
    due_date: day,
  })
  .transform((b) => ({ kind: b.kind, periodFrom: b.period_from, dueDate: b.due_date }));

const requestShape = {
  id: z.string(),
  version: z.number().int(),
  sent_at: z.string().nullable(),
  cash: paise,
  cash_by: z.string().nullable(),
  cash_at: z.string().nullable(),
  cash_confirmed: z.boolean(),
  claimed: z.boolean(),
  claimed_at: z.string().nullable(),
  disputed: z.boolean(),
  screenshots: z.number().int(),
  rest: paise,
  asked: z.boolean(),
  asked_reason: z.string().nullable(),
  flag: z
    .object({
      reason: z.enum(FLAG_REASONS),
      note: z.string().nullable(),
      at: z.string(),
      reply: z
        .object({
          note: z.string(),
          closed: z.boolean(),
          by: z.string().nullable(),
          at: z.string(),
        })
        .nullable(),
    })
    .nullable(),
  owner_turn: z.boolean(),
};
const request = z.object(requestShape);
export type RentRequest = z.infer<typeof request>;

export const sentOf = (r: RentRequest): SentPayment => ({
  cash: r.cash,
  cashBy: r.cash_by,
  cashConfirmed: r.cash_confirmed,
  claimed: r.claimed,
  disputed: r.disputed,
  screenshots: r.screenshots,
  rest: r.rest,
  asked: r.asked,
});

const figures = { billed: paise, collected: paise, waiting: paise, due: paise };
const desk = z.object({
  has_warden: z.boolean(),
  month: z.object({
    ...figures,
    people: z.number().int(),
    online: paise,
    cash: paise,
    from: day,
  }),
  months: z.array(z.object({ ...figures, from: day })),
  requests: z.array(
    z.object({
      ...requestShape,
      ...{ invoice_id: z.string(), tenancy_id: z.string(), bill, state },
      ...{ total: paise, paid: paise, left: paise },
    }),
  ),
  /** The oldest bill with something left, else the newest, for each resident. */
  residents: z.array(
    z.object({
      ...{ tenancy_id: z.string(), invoice_id: z.string(), bill, state },
      ...{ total: paise, paid: paise, waiting: paise, due: paise },
    }),
  ),
});
export type RentDesk = z.infer<typeof desk>;
export type DeskRequest = RentDesk['requests'][number];

/** Only for the PG's owner. `month`: its first day; none: this month. */
export const loadRentDesk = cache(
  async (supabase: Supabase, propertyId: string, month?: string): Promise<RentDesk> => {
    const { data, error } = await supabase.rpc('rent_desk', {
      p_property_id: propertyId,
      ...(month ? { p_month: month } : {}),
    });
    if (error) throw error;
    return desk.parse(data);
  },
);

const EVENTS = [
  'screenshot_sent',
  'cash_claimed',
  'cash_confirmed',
  'cash_disputed',
  'cash_recorded',
  'cash_changed',
  'cash_removed',
  'to_owner',
  'flagged',
  'unflagged',
  'replied',
  'asked_again',
  'sent_back',
  'approved',
  'cash_approved',
  'owner_cash',
  'undone',
  'closed',
  'bill_changed',
] as const;
export type BillEventKind = (typeof EVENTS)[number];

const ownerBill = z.object({
  invoice_id: z.string(),
  tenancy_id: z.string(),
  property_id: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  floor: z.string().nullable(),
  room: z.string().nullable(),
  bed: z.string().nullable(),
  bill,
  total: paise,
  paid: paise,
  left: paise,
  due: paise,
  waiting: paise,
  state,
  has_warden: z.boolean(),
  warden: z.string().nullable(),
  request: request.nullable(),
  lines: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      description: z.string(),
      amount: paise,
      cancelled: z.boolean(),
    }),
  ),
  payments: z.array(
    z.object({
      id: z.string(),
      request_id: z.string().nullable(),
      amount: paise,
      method: z.enum(['upi', 'cash', 'deposit']),
      status: z.enum(['pending', 'confirmed', 'rejected']),
      sent_at: z.string(),
      decided_at: z.string().nullable(),
    }),
  ),
  events: z.array(
    z.object({
      kind: z.enum(EVENTS),
      role: z.enum(['owner', 'warden', 'tenant']),
      by: z.string().nullable(),
      amount: z.number().nullable(),
      note: z.string().nullable(),
      at: z.string(),
    }),
  ),
});
export type OwnerBill = z.infer<typeof ownerBill>;

export async function loadOwnerBill(
  supabase: Supabase,
  invoiceId: string,
): Promise<OwnerBill | null> {
  if (!z.uuid().safeParse(invoiceId).success) return null;
  const { data, error } = await supabase.rpc('owner_bill', { p_invoice_id: invoiceId });
  if (error) throw error;
  return data === null ? null : ownerBill.parse(data);
}

const wardenDesk = z.object({
  bills: z.array(
    z.object({
      ...{ invoice_id: z.string(), tenancy_id: z.string(), name: z.string() },
      ...{ room: z.string().nullable(), bed: z.string().nullable(), bill, state },
      ...{ total: paise, left: paise, cash: paise, due: paise },
      ...{ cash_by: z.string().nullable(), claimed: z.boolean(), cash_confirmed: z.boolean() },
      disputed: z.boolean(),
      flag: z
        .object({
          ...{ request_id: z.string(), reason: z.enum(FLAG_REASONS), note: z.string().nullable() },
          ...{ at: z.string(), reply: z.string().nullable(), closed: z.boolean().nullable() },
          replied_at: z.string().nullable(),
        })
        .nullable(),
    }),
  ),
  holding: z.array(
    z.object({
      ...{ id: z.string(), name: z.string(), room: z.string().nullable() },
      ...{ amount: paise, on: day },
    }),
  ),
});
export type WardenDesk = z.infer<typeof wardenDesk>;
export type WardenBill = WardenDesk['bills'][number];

export async function loadWardenDesk(supabase: Supabase, propertyId: string): Promise<WardenDesk> {
  const { data, error } = await supabase.rpc('warden_desk', { p_property_id: propertyId });
  if (error) throw error;
  return wardenDesk.parse(data);
}

export const isOpen = (s: BillState) => s !== 'paid';
