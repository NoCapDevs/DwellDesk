'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import type { PostgrestError } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  formatDate,
  formatINR,
  localDate,
  parseRupeesInput,
  whatsappLink,
  type Paise,
} from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { businessToday } from '@/lib/bed-board';
import { inParts } from '@/lib/long-lists';
import { createDueBills, findDueBills } from '@/lib/rent';
import { loadResidentMoney, type ResidentMoney } from '@/lib/rent-view';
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
  if (!ctx.current) return fail('invalid_input', 'Add your PG first.');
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

/** One resident's bills and payments, read when the owner opens them on Rent. */
export async function openResident(tenancyId: string): Promise<ActionResult<ResidentMoney>> {
  const ctx = await requireOwner();
  if (!ctx.current || !z.uuid().safeParse(tenancyId).success) {
    return fail('invalid_input', 'Resident not found.');
  }
  return ok(await loadResidentMoney(await createClient(), ctx.current.id, tenancyId));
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

// ---------------------------------------------------------------------------
// Reminders and tenant links (spec docs/specs/2026-12-13-tenant-page)
// ---------------------------------------------------------------------------
export interface Reminder {
  tenancyId: string;
  name: string;
  link: string;
  whatsapp: string;
}

async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export async function prepareReminders(tenancyIds: string[]): Promise<ActionResult<Reminder[]>> {
  const ctx = await requireOwner();
  const ids = z.array(z.uuid()).min(1).max(300).safeParse(tenancyIds);
  if (!ids.success) return fail('invalid_input', 'Pick who to remind.');
  const supabase = await createClient();
  const read = await Promise.all([
    inParts(ids.data, (part) =>
      supabase.from('tenancies').select('id, tenants(full_name, phone)').in('id', part),
    ),
    inParts(ids.data, (part) =>
      supabase
        .from('tenancy_balances')
        .select('tenancy_id, due, oldest_due')
        .in('tenancy_id', part),
    ),
  ]).catch((e: PostgrestError) => fromDb(e));
  if ('ok' in read) return read;
  const [people, balances] = read;

  const origin = await siteOrigin();
  const today = businessToday();
  const out: Reminder[] = [];
  for (const p of people) {
    const { data: token, error } = await supabase.rpc('tenant_link_token', { p_tenancy_id: p.id });
    if (error) return fromDb(error);
    const b = balances.find((x) => x.tenancy_id === p.id);
    const name = p.tenants?.full_name ?? '';
    const first = name.split(/\s+/)[0] ?? name;
    const link = `${origin}/t/${token}`;
    const due = (b?.due ?? 0) as Paise;
    const when = b?.oldest_due ? localDate(b.oldest_due) : null;
    const text =
      due > 0
        ? `Hi ${first}, your rent of ${formatINR(due)} at ${ctx.orgName} ${
            when && when < today
              ? `was due on ${formatDate(when)}`
              : when
                ? `is due on ${formatDate(when)}`
                : 'is due'
          }. Pay by UPI and see your bills here: ${link}`
        : `Hi ${first}, here is your ${ctx.orgName} page for rent and bills: ${link}`;
    out.push({ tenancyId: p.id, name, link, whatsapp: whatsappLink(p.tenants?.phone ?? '', text) });
  }
  const { error: nErr } = await supabase.rpc('note_reminders', {
    p_tenancy_ids: out.map((r) => r.tenancyId),
  });
  if (nErr) return fromDb(nErr);
  return ok(out);
}

export async function newTenantLink(tenancyId: string): Promise<ActionResult<Reminder[]>> {
  await requireOwner();
  if (!z.uuid().safeParse(tenancyId).success) return fail('invalid_input', 'Resident not found.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_tenant_link', { p_tenancy_id: tenancyId });
  if (error) return fromDb(error);
  return prepareReminders([tenancyId]);
}
