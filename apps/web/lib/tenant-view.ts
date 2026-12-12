import { z } from 'zod';
import { localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import { createAnonClient } from './supabase/anon';
import type { PaymentMethod } from '@/lib/payment-label';

/** Shape of `tenant_view(token)` (spec docs/specs/2026-12-13-tenant-page). */
const schema = z.object({
  pg_name: z.string(),
  property: z.object({ name: z.string(), city: z.string() }),
  tenant_name: z.string(),
  place: z.string().nullable(),
  join_date: z.string(),
  move_out_date: z.string().nullable(),
  due: z.number().int(),
  advance: z.number().int(),
  oldest_due: z.string().nullable(),
  upi: z.object({ id: z.string(), payee: z.string() }).nullable(),
  bills: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['rent', 'one_off', 'opening', 'deposit']),
      period_from: z.string().nullable(),
      period_to: z.string().nullable(),
      due_date: z.string(),
      total: z.number().int(),
      outstanding: z.number().int(),
      lines: z.array(
        z.object({ description: z.string(), amount: z.number().int(), cancelled: z.boolean() }),
      ),
    }),
  ),
  payments: z.array(
    z.object({
      amount: z.number().int(),
      method: z.enum(['upi', 'cash', 'deposit']),
      upi_ref: z.string().nullable(),
      paid_on: z.string(),
      status: z.enum(['pending', 'confirmed', 'rejected']),
    }),
  ),
});

export type TenantView = {
  pgName: string;
  location: string;
  firstName: string;
  place: string | null;
  moveOut: LocalDate | null;
  due: Paise;
  advance: Paise;
  oldestDue: LocalDate | null;
  upi: { id: string; payee: string } | null;
  bills: {
    id: string;
    kind: 'rent' | 'one_off' | 'opening' | 'deposit';
    periodFrom: LocalDate | null;
    periodTo: LocalDate | null;
    dueDate: LocalDate;
    total: Paise;
    outstanding: Paise;
    lines: { description: string; amount: Paise; cancelled: boolean }[];
  }[];
  payments: {
    amount: Paise;
    method: PaymentMethod;
    upiRef: string | null;
    paidOn: LocalDate;
    status: string;
  }[];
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
    due: v.due as Paise,
    advance: v.advance as Paise,
    oldestDue: v.oldest_due ? localDate(v.oldest_due) : null,
    upi: v.upi,
    bills: v.bills.map((b) => ({
      id: b.id,
      kind: b.kind,
      periodFrom: b.period_from ? localDate(b.period_from) : null,
      periodTo: b.period_to ? localDate(b.period_to) : null,
      dueDate: localDate(b.due_date),
      total: b.total as Paise,
      outstanding: b.outstanding as Paise,
      lines: b.lines.map((l) => ({ ...l, amount: l.amount as Paise })),
    })),
    payments: v.payments.map((p) => ({
      amount: p.amount as Paise,
      method: p.method,
      upiRef: p.upi_ref,
      paidOn: localDate(p.paid_on),
      status: p.status,
    })),
  };
}
