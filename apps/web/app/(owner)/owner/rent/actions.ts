'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { parseRupeesInput } from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { businessToday } from '@/lib/bed-board';
import { createDueBills, findDueBills } from '@/lib/rent';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/** Owner money actions. Spec: docs/specs/2026-12-13-rent-and-payments/spec.md */
type State = ActionResult<string | undefined> | null;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const money = (message: string) =>
  z.string().transform((v, ctx) => {
    const p = parseRupeesInput(v);
    if (p === null) {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
    return p;
  });
const wholeRupees = (message: string) => money(message).refine((p) => p % 100 === 0, message);

function done(message?: string): ActionResult<string | undefined> {
  revalidatePath('/owner/rent');
  revalidatePath('/owner/beds');
  revalidatePath('/owner');
  return ok(message);
}

export async function createBills(_prev: State, _form: FormData): Promise<State> {
  const ctx = await requireOwner();
  if (!ctx.current) return fail('invalid_input', 'Add your building first.');
  const supabase = await createClient();
  const today = businessToday();
  try {
    const due = await findDueBills(supabase, ctx.current.id, today);
    const n = await createDueBills(supabase, due, today);
    return done(
      n === 0 ? 'Bills are up to date' : n === 1 ? '1 bill created' : `${n} bills created`,
    );
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e) return fromDb(e as Parameters<typeof fromDb>[0]);
    throw e;
  }
}

const paymentSchema = z
  .object({
    tenancyId: z.uuid(),
    amount: money('Enter the amount received'),
    method: z.enum(['cash', 'upi'], 'Choose cash or UPI'),
    upiRef: z.string().optional().default(''),
    paidOn: date,
    note: z.string().max(200).optional().default(''),
  })
  .refine((v) => v.method === 'cash' || /^[A-Za-z0-9]{6,35}$/.test(v.upiRef.replace(/\s/g, '')), {
    path: ['upiRef'],
    message: 'Enter the UPI reference number (usually 12 digits)',
  });

export async function recordPayment(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = paymentSchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('record_payment', {
    p_tenancy_id: v.tenancyId,
    p_amount: v.amount,
    p_method: v.method,
    p_upi_ref: v.method === 'upi' ? v.upiRef : '',
    p_paid_on: v.paidOn,
    p_note: v.note,
  });
  return error ? fromDb(error) : done('Payment saved');
}

const decideSchema = z.object({
  paymentId: z.uuid(),
  decision: z.enum(['confirm', 'reject']),
  reason: z.string().max(200).optional().default(''),
});

export async function decidePayment(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = decideSchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  if (v.decision === 'reject' && v.reason.trim() === '') {
    return fail('invalid_input', 'Say why it isn’t accepted.', {
      reason: 'Say why it isn’t accepted',
    });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc('decide_payment', {
    p_payment_id: v.paymentId,
    p_confirm: v.decision === 'confirm',
    p_reason: v.reason,
  });
  return error
    ? fromDb(error)
    : done(v.decision === 'confirm' ? 'Payment confirmed' : 'Marked as not received');
}

const chargeSchema = z.object({
  tenancyId: z.uuid(),
  description: z.string().trim().min(1, 'Say what the charge is for').max(120),
  amount: wholeRupees('Enter the amount in whole rupees'),
  dueDate: date,
});

export async function addCharge(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = chargeSchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_charge', {
    p_tenancy_id: v.tenancyId,
    p_description: v.description,
    p_amount: v.amount,
    p_due_date: v.dueDate,
  });
  return error ? fromDb(error) : done('Charge added');
}

const cancelSchema = z.object({
  lineId: z.uuid(),
  reason: z.string().trim().min(1, 'Say why you are cancelling it').max(100),
});

export async function cancelLine(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = cancelSchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_line', {
    p_line_id: parsed.data.lineId,
    p_reason: parsed.data.reason,
  });
  return error ? fromDb(error) : done('Charge cancelled');
}
