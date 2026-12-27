import { z } from 'zod';
import { localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import type { PaymentMethod } from '@/lib/payment-label';
import { asDate, billName } from '@/lib/rent-words';
import { createAnonClient } from '@/lib/supabase/anon';
import type { Supabase } from '@/lib/supabase/server';

/** Receipts (1.13). Spec: docs/specs/2026-12-15-receipts/spec.md */
export const receiptNumber = (n: number) => `R-${String(n).padStart(4, '0')}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const schema = z.object({
  number: z.number().int(),
  issued_on: z.string(),
  cancelled: z.boolean(),
  amount: z.number().int(),
  paid_on: z.string(),
  parts: z.array(
    z.object({ method: z.enum(['upi', 'cash', 'deposit']), amount: z.number().int() }),
  ),
  sent_at: z.string(),
  approved_at: z.string().nullable(),
  bill: z
    .object({
      kind: z.enum(['rent', 'one_off', 'opening', 'deposit']),
      period_from: z.string().nullable(),
      due_date: z.string(),
    })
    .nullable(),
  org_name: z.string(),
  building: z.string(),
  address: z.string().nullable(),
  city: z.string(),
  tenant_name: z.string(),
  room: z.string().nullable(),
  bed: z.string().nullable(),
});

export interface Receipt {
  number: string;
  issuedOn: LocalDate;
  cancelled: boolean;
  amount: Paise;
  paidOn: LocalDate;
  /** Cash, online, or both. */
  parts: { method: PaymentMethod; amount: Paise }[];
  sentAt: string;
  approvedAt: string | null;
  /** "December rent"; null for payments from before, which name no bill. */
  bill: string | null;
  pgName: string;
  building: string;
  address: string;
  tenantName: string;
  place: string | null;
}

function toReceipt(raw: unknown): Receipt | null {
  if (!raw) return null;
  const r = schema.parse(raw);
  return {
    number: receiptNumber(r.number),
    issuedOn: localDate(r.issued_on),
    cancelled: r.cancelled,
    amount: r.amount as Paise,
    paidOn: localDate(r.paid_on),
    parts: r.parts.map((p) => ({ method: p.method, amount: p.amount as Paise })),
    sentAt: r.sent_at,
    approvedAt: r.approved_at,
    bill: r.bill
      ? billName({
          kind: r.bill.kind,
          periodFrom: asDate(r.bill.period_from),
          dueDate: localDate(r.bill.due_date),
        })
      : null,
    pgName: r.org_name,
    building: r.building,
    address: [r.address, r.city].filter(Boolean).join(', '),
    tenantName: r.tenant_name,
    place: r.room ? `Room ${r.room}${r.bed ? ` · ${r.bed}` : ''}` : null,
  };
}

/** For the tenant, through their link. */
export async function loadTenantReceipt(token: string, paymentId: string): Promise<Receipt | null> {
  if (!UUID.test(paymentId)) return null;
  const { data, error } = await createAnonClient().rpc('receipt_view', {
    p_payment_id: paymentId,
    p_token: token,
  });
  if (error) throw error;
  return toReceipt(data);
}

/** For the owner (the database refuses anyone else). */
export async function loadOwnerReceipt(
  supabase: Supabase,
  paymentId: string,
): Promise<Receipt | null> {
  if (!UUID.test(paymentId)) return null;
  const { data, error } = await supabase.rpc('receipt_view', { p_payment_id: paymentId });
  if (error) throw error;
  return toReceipt(data);
}

export interface ReceiptLine {
  paymentId: string;
  number: string;
  amount: Paise;
  paidOn: LocalDate;
  cancelled: boolean;
}

export async function loadTenantReceipts(token: string): Promise<ReceiptLine[]> {
  const { data, error } = await createAnonClient().rpc('tenant_receipt_numbers', {
    p_token: token,
  });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    paymentId: r.payment_id,
    number: receiptNumber(r.number),
    amount: r.amount as Paise,
    paidOn: localDate(r.paid_on),
    cancelled: r.cancelled,
  }));
}
