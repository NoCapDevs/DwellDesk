import { z } from 'zod';
import { localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import { createAnonClient } from './supabase/anon';
import type { PaymentMethod } from '@/lib/payment-label';
import {
  BILL_STATES,
  FLAG_REASONS,
  type BillName,
  type BillState,
  type FlagReason,
} from '@/lib/rent-words';

/** Shape of `tenant_view(token)` (specs docs/specs/2026-12-13-tenant-page and 2026-12-27-rent-proof). */
const schema = z.object({
  pg_name: z.string(),
  property: z.object({ name: z.string(), city: z.string() }),
  tenant_name: z.string(),
  place: z.string().nullable(),
  join_date: z.string(),
  move_out_date: z.string().nullable(),
  due: z.number().int(),
  advance: z.number().int(),
  has_warden: z.boolean(),
  bills: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['rent', 'one_off', 'opening', 'deposit']),
      period_from: z.string().nullable(),
      period_to: z.string().nullable(),
      due_date: z.string(),
      total: z.number().int(),
      outstanding: z.number().int(),
      state: z.enum(BILL_STATES),
      sent_at: z.string().nullable(),
      cash: z.number().int(),
      cash_by: z.string().nullable(),
      rest: z.number().int(),
      screenshots: z.number().int(),
      claimed: z.boolean(),
      cash_confirmed: z.boolean(),
      disputed: z.boolean(),
      flag_reason: z.enum(FLAG_REASONS).nullable(),
      asked_reason: z.string().nullable(),
      approved: z.array(
        z.object({
          payment_id: z.string(),
          amount: z.number().int(),
          sent_at: z.string(),
          approved_at: z.string().nullable(),
        }),
      ),
      lines: z.array(
        z.object({ description: z.string(), amount: z.number().int(), cancelled: z.boolean() }),
      ),
    }),
  ),
  payments: z.array(
    z.object({
      amount: z.number().int(),
      method: z.enum(['upi', 'cash', 'deposit']),
      paid_on: z.string(),
      status: z.enum(['pending', 'confirmed', 'rejected']),
    }),
  ),
});

export interface TenantBill extends BillName {
  id: string;
  periodTo: LocalDate | null;
  total: Paise;
  /** Not approved yet, whatever was sent. */
  left: Paise;
  state: BillState;
  sentAt: string | null;
  /** Recorded by the warden, not approved yet. */
  cash: Paise;
  cashBy: string | null;
  cashConfirmed: boolean;
  /** What is still to pay after that cash. */
  rest: Paise;
  screenshots: number;
  claimed: boolean;
  disputed: boolean;
  flagReason: FlagReason | null;
  /** What the owner wrote when asking for it again. */
  askedReason: string | null;
  approved: { paymentId: string; amount: Paise; sentAt: string; approvedAt: string | null }[];
  lines: { description: string; amount: Paise; cancelled: boolean }[];
}

export type TenantView = {
  pgName: string;
  location: string;
  firstName: string;
  place: string | null;
  moveOut: LocalDate | null;
  hasWarden: boolean;
  due: Paise;
  advance: Paise;
  bills: TenantBill[];
  payments: { amount: Paise; method: PaymentMethod; paidOn: LocalDate; status: string }[];
};

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function loadTenantView(token: string): Promise<TenantView | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const { data, error } = await createAnonClient().rpc('tenant_view', { p_token: token });
  if (error) throw error;
  if (data === null) return null;
  const v = schema.parse(data);
  return {
    pgName: v.pg_name,
    location: `${v.property.name} · ${v.property.city}`,
    firstName: v.tenant_name.split(/\s+/)[0] ?? v.tenant_name,
    place: v.place,
    moveOut: v.move_out_date ? localDate(v.move_out_date) : null,
    hasWarden: v.has_warden,
    due: v.due as Paise,
    advance: v.advance as Paise,
    bills: v.bills.map((b) => ({
      id: b.id,
      kind: b.kind,
      periodFrom: b.period_from ? localDate(b.period_from) : null,
      periodTo: b.period_to ? localDate(b.period_to) : null,
      dueDate: localDate(b.due_date),
      total: b.total as Paise,
      left: b.outstanding as Paise,
      state: b.state,
      sentAt: b.sent_at,
      cash: b.cash as Paise,
      cashBy: b.cash_by,
      cashConfirmed: b.cash_confirmed,
      rest: b.rest as Paise,
      screenshots: b.screenshots,
      claimed: b.claimed,
      disputed: b.disputed,
      flagReason: b.flag_reason,
      askedReason: b.asked_reason,
      approved: b.approved.map((a) => ({
        paymentId: a.payment_id,
        amount: a.amount as Paise,
        sentAt: a.sent_at,
        approvedAt: a.approved_at,
      })),
      lines: b.lines.map((l) => ({ ...l, amount: l.amount as Paise })),
    })),
    payments: v.payments.map((p) => ({
      amount: p.amount as Paise,
      method: p.method,
      paidOn: localDate(p.paid_on),
      status: p.status,
    })),
  };
}
