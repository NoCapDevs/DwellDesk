'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { normalizeIndianPhone, PhoneError } from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { getSession, requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

type State = ActionResult | null;

function refresh() {
  for (const p of ['/owner/residents', '/warden/residents', '/owner', '/warden']) revalidatePath(p);
}

async function staff() {
  const session = await getSession();
  if (!session?.context) return null;
  return createClient();
}

const rupees = (message: string) =>
  z
    .string()
    .transform((v) => v.replace(/[,\s₹]/g, ''))
    .pipe(z.string().regex(/^\d{1,7}$/, message))
    .transform((v) => Number(v) * 100);

const amounts = z.object({
  rent: rupees('Enter the rent in rupees').refine((n) => n > 0, 'Enter the rent in rupees'),
  deposit: rupees('Enter the deposit held in rupees, 0 if none'),
  paid: z.literal('on').optional(),
});

/** Owner or warden: rent, deposit held and "paid this month", then confirm. */
export async function confirmClaim(_prev: State, form: FormData): Promise<State> {
  const supabase = await staff();
  if (!supabase) return fail('forbidden', 'Please sign in again.');
  const parsed = amounts.extend({ claimId: z.uuid() }).safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  const { error } = await supabase.rpc('confirm_claim', {
    p_claim_id: v.claimId,
    p_monthly_rent: v.rent,
    p_deposit_held: v.deposit,
    p_paid_this_month: v.paid === 'on',
  });
  if (error) return fromDb(error);
  refresh();
  return ok(undefined);
}

async function byId(fn: 'reject_claim' | 'reopen_claim', claimId: string): Promise<ActionResult> {
  const supabase = await staff();
  if (!supabase || !z.uuid().safeParse(claimId).success)
    return fail('forbidden', 'Please sign in again.');
  const { error } = await supabase.rpc(fn, { p_claim_id: claimId });
  if (error) return fromDb(error);
  refresh();
  return ok(undefined);
}
export const rejectClaim = async (claimId: string) => byId('reject_claim', claimId);
export const reopenClaim = async (claimId: string) => byId('reopen_claim', claimId);

/** Someone living in a grey bed who won't fill the form: staff add them, confirmed. */
export async function addResident(_prev: State, form: FormData): Promise<State> {
  const supabase = await staff();
  if (!supabase) return fail('forbidden', 'Please sign in again.');
  const raw = formObject(form);
  const parsed = amounts
    .extend({ bedId: z.uuid(), name: z.string().trim().min(1, 'Enter their name').max(120) })
    .safeParse(raw);
  if (!parsed.success) return fromZod(parsed.error);
  let phone: string;
  try {
    phone = normalizeIndianPhone(String(raw.phone ?? ''));
  } catch (e) {
    if (e instanceof PhoneError) return fail('invalid_input', e.message, { phone: e.message });
    throw e;
  }
  const v = parsed.data;
  const { error } = await supabase.rpc('add_resident_claim', {
    p_bed_id: v.bedId,
    p_full_name: v.name,
    p_phone: phone,
    p_monthly_rent: v.rent,
    p_deposit_held: v.deposit,
    p_paid_this_month: v.paid === 'on',
  });
  if (error) return fromDb(error);
  refresh();
  return ok(undefined);
}

export async function markEmpty(bedId: string, empty: boolean): Promise<ActionResult> {
  const supabase = await staff();
  if (!supabase || !z.uuid().safeParse(bedId).success)
    return fail('forbidden', 'Please sign in again.');
  const { error } = await supabase.rpc('mark_bed_empty', { p_bed_id: bedId, p_empty: empty });
  if (error) return fromDb(error);
  refresh();
  return ok(undefined);
}

/** Owner: everyone confirmed starts on DwellDesk; the link closes. */
export async function lockResidents(): Promise<ActionResult<number>> {
  const ctx = await requireOwner();
  if (!ctx.current) return fail('not_found', 'PG not found.');
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('lock_residents', { p_property_id: ctx.current.id });
  if (error) return fromDb(error);
  refresh();
  revalidatePath('/owner/beds');
  revalidatePath('/owner/rent');
  return ok(data);
}
