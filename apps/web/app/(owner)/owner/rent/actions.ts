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
import { changeRent } from '@/lib/change-rent';
import { changeBills, loadChangeStay } from '@/lib/change-rent-data';
import { loadResidentMoney } from '@/lib/rent-view';
import { FLAG_REASONS } from '@/lib/rent-words';
import { sendAlertsSoon } from '@/lib/wa/soon';
import type { Json } from '@dwelldesk/db';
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
  revalidatePath('/owner/rent/[invoiceId]', 'page');
  revalidatePath('/owner/residents/[tenancyId]', 'page');
  sendAlertsSoon();
  return ok(message);
}

export async function createBills(_prev: State, _form: FormData): Promise<State> {
  const ctx = await requireOwner();
  if (!ctx.current) return fail('invalid_input', 'Add your PG first.');
  const supabase = await createClient();
  const today = businessToday();
  try {
    const due = await findDueBills(supabase, ctx.current.id, today);
    const n = await createDueBills(supabase, due);
    return done(
      n === 0 ? 'Bills are up to date' : n === 1 ? '1 bill created' : `${n} bills created`,
    );
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e) return fromDb(e as Parameters<typeof fromDb>[0]);
    throw e;
  }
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
    : done(v.decision === 'confirm' ? 'Payment approved' : 'Marked as not received');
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
// What was sent for a bill (spec docs/specs/2026-12-27-rent-proof). Each names the version the
// owner was looking at: if something changed since, the database asks them to look again.
// ---------------------------------------------------------------------------
const seen = z.object({ requestId: z.uuid(), version: z.number().int() });
export type Seen = z.infer<typeof seen>;

export async function approveRent(
  on: Seen,
  left: number,
  cashOnly: boolean,
): Promise<ActionResult<string | undefined>> {
  await requireOwner();
  const v = seen
    .extend({ left: z.number().int(), cashOnly: z.boolean() })
    .safeParse({ ...on, left, cashOnly });
  if (!v.success) return fromZod(v.error);
  const { error } = await (
    await createClient()
  ).rpc('approve_rent', {
    p_request_id: v.data.requestId,
    p_version: v.data.version,
    p_left: v.data.left,
    p_cash_only: v.data.cashOnly,
  });
  return error ? fromDb(error) : done();
}

export async function flagRent(
  on: Seen,
  reason: string,
  note: string,
): Promise<ActionResult<string | undefined>> {
  await requireOwner();
  const v = seen
    .extend({ reason: z.enum(FLAG_REASONS, 'Pick a reason'), note: z.string().trim().max(500) })
    .safeParse({ ...on, reason, note });
  if (!v.success) return fail('invalid_input', v.error.issues[0]?.message ?? 'Pick a reason');
  const { error } = await (
    await createClient()
  ).rpc('flag_rent', {
    p_request_id: v.data.requestId,
    p_version: v.data.version,
    p_reason: v.data.reason,
    p_note: v.data.note,
  });
  return error ? fromDb(error) : done();
}

export async function unflagRent(on: Seen): Promise<ActionResult<string | undefined>> {
  await requireOwner();
  const v = seen.safeParse(on);
  if (!v.success) return fromZod(v.error);
  const { error } = await (
    await createClient()
  ).rpc('unflag_rent', {
    p_request_id: v.data.requestId,
    p_version: v.data.version,
  });
  return error ? fromDb(error) : done();
}

export async function askRentAgain(
  on: Seen,
  reason: string,
): Promise<ActionResult<string | undefined>> {
  await requireOwner();
  const v = seen
    .extend({ reason: z.string().trim().min(1, 'Say why, so they know what to send').max(200) })
    .safeParse({ ...on, reason });
  if (!v.success) return fail('invalid_input', v.error.issues[0]?.message ?? 'Say why');
  const { error } = await (
    await createClient()
  ).rpc('ask_rent_again', {
    p_request_id: v.data.requestId,
    p_version: v.data.version,
    p_reason: v.data.reason,
  });
  return error ? fromDb(error) : done();
}

/** Written down first (audit); only then may the owner's own session sign 5-minute links. */
export async function viewProofs(requestId: string): Promise<ActionResult<string[]>> {
  await requireOwner();
  if (!z.uuid().safeParse(requestId).success) return fail('invalid_input', 'Payment not found.');
  const supabase = await createClient();
  const { data: paths, error } = await supabase.rpc('log_proof_view', { p_request_id: requestId });
  if (error) return fromDb(error);
  if (paths.length === 0) return ok([]);
  const { data, error: signErr } = await supabase.storage
    .from('proofs')
    .createSignedUrls(paths, 300);
  const urls = (data ?? []).flatMap((d) => (d.signedUrl ? [d.signedUrl] : []));
  if (signErr || urls.length !== paths.length)
    return fail('internal', 'The screenshot didn’t open. Try again.');
  return ok(urls);
}

const cashSchema = z.object({
  invoiceId: z.uuid(),
  left: z.coerce.number().int(),
  amount: wholeRupees('Enter the cash in whole rupees'),
});
/** The owner took the cash themself: approved at once. */
export async function receivedCash(
  invoiceId: string,
  left: number,
  amount: string,
): Promise<ActionResult<string | undefined>> {
  await requireOwner();
  const v = cashSchema.safeParse({ invoiceId, left, amount });
  if (!v.success) return fail('invalid_input', v.error.issues[0]?.message ?? 'Enter the cash');
  const { error } = await (
    await createClient()
  ).rpc('owner_received_cash', {
    p_invoice_id: v.data.invoiceId,
    p_amount: v.data.amount,
    p_left: v.data.left,
  });
  return error ? fromDb(error) : done();
}

const changeSchema = z.object({
  tenancyId: z.uuid(),
  billId: z.uuid().nullable(),
  /** The bill's total on their screen. */
  seenTotal: z.number().int(),
  rent: z.string(),
  onwards: z.boolean(),
  removeLateFee: z.boolean(),
});
/** Works the bills out again here; the page's own figures are only a preview. */
export async function changeRentOrFee(
  input: z.input<typeof changeSchema>,
): Promise<ActionResult<string | undefined>> {
  const ctx = await requireOwner();
  const p = changeSchema.safeParse(input);
  if (!ctx.current || !p.success) return fail('invalid_input', 'Check the new rent.');
  const v = p.data;
  const rent = v.rent.trim() === '' ? null : parseRupeesInput(v.rent);
  if (v.rent.trim() !== '' && (rent === null || rent % 100 !== 0 || rent <= 0))
    return fail('invalid_input', 'Enter the new monthly rent in whole rupees.');
  const supabase = await createClient();
  const [stay, money] = await Promise.all([
    loadChangeStay(supabase, v.tenancyId),
    loadResidentMoney(supabase, ctx.current.id, v.tenancyId),
  ]);
  if (!stay) return fail('invalid_input', 'Resident not found.');
  const change = changeRent({
    stay,
    bills: changeBills(money.bills),
    billId: v.billId,
    rent,
    onwards: v.onwards,
    removeLateFee: v.removeLateFee,
  });
  const { error } = await supabase.rpc('change_bill', {
    p_tenancy_id: v.tenancyId,
    // The generated types don't know that this may be null: no unpaid bill to look at.
    p_invoice_id: v.billId as string,
    p_seen_total: v.seenTotal,
    p_remove_late_fee: v.removeLateFee,
    p_bills: change.bills as unknown as Json,
    ...(rent === null ? {} : { p_rent: rent }),
    ...(change.from === null ? {} : { p_from: change.from }),
  });
  return error ? fromDb(error) : done();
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
        // What waits for approval isn't asked for again. A few bills each, 100 people a time.
        .from('bill_status')
        .select('tenancy_id, due, due_date')
        .gt('due', 0)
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
    const bills = balances.filter((x) => x.tenancy_id === p.id);
    const name = p.tenants?.full_name ?? '';
    const first = name.split(/\s+/)[0] ?? name;
    const link = `${origin}/t/${token}`;
    const due = bills.reduce((sum, b) => sum + (b.due ?? 0), 0) as Paise;
    const oldest = bills.map((b) => b.due_date!).sort()[0];
    const when = oldest ? localDate(oldest) : null;
    const text =
      due > 0
        ? `Hi ${first}, your rent of ${formatINR(due)} at ${ctx.orgName} ${
            when && when < today
              ? `was due on ${formatDate(when)}`
              : when
                ? `is due on ${formatDate(when)}`
                : 'is due'
          }. Pay at the PG desk, then send your proof here: ${link}`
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
