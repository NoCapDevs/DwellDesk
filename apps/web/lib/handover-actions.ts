'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { parseRupeesInput } from '@dwelldesk/core';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { requireOwner, requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { sendAlertsSoon } from '@/lib/wa/soon';

type State = ActionResult<string | undefined> | null;

/** Warden: several cash payments handed over at once; each waits for the owner's OK. */
export async function recordHandover(_prev: State, form: FormData): Promise<State> {
  const ctx = await requireWarden();
  if (!ctx.current) return fail('forbidden', 'You haven’t been given a PG yet.');
  const tenancies = form.getAll('tenancyId').map(String);
  const amounts = form.getAll('amount').map(String);
  const paidOns = form.getAll('paidOn').map(String);
  const handedOn = String(form.get('handedOn') ?? '');
  const note = String(form.get('note') ?? '').trim();
  const errors: Record<string, string> = {};
  const items: { tenancy_id: string; amount: number; paid_on: string }[] = [];
  tenancies.forEach((t, i) => {
    const amount = parseRupeesInput(amounts[i] ?? '');
    if (!t && !amounts[i]) return; // an empty row
    if (!z.uuid().safeParse(t).success) errors[`tenancyId.${i}`] = 'Pick a resident';
    if (amount === null || amount <= 0) errors[`amount.${i}`] = 'Enter the amount';
    else if (amount % 100 !== 0) errors[`amount.${i}`] = 'Whole rupees only';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOns[i] ?? '')) errors[`paidOn.${i}`] = 'Pick a date';
    items.push({ tenancy_id: t, amount: amount ?? 0, paid_on: paidOns[i] ?? handedOn });
  });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(handedOn)) errors.handedOn = 'Pick the day you hand it over';
  if (Object.keys(errors).length) return fail('invalid_input', 'Please check the rows.', errors);
  if (items.length === 0) return fail('invalid_input', 'Add at least one payment');
  const { error } = await (
    await createClient()
  ).rpc('record_cash_handover', {
    p_property_id: ctx.current.id,
    p_handed_on: handedOn,
    p_items: items,
    p_note: note,
  });
  if (error) return fromDb(error);
  sendAlertsSoon();
  revalidatePath('/warden/cash');
  revalidatePath('/owner');
  revalidatePath('/owner/rent');
  return ok(
    `Sent ${items.length} ${items.length === 1 ? 'payment' : 'payments'} to the owner for OK`,
  );
}

/** Owner: confirm every payment still waiting in a handover. */
export async function confirmHandover(id: string): Promise<ActionResult<string>> {
  await requireOwner();
  if (!z.uuid().safeParse(id).success) return fail('invalid_input', 'Please reload.');
  const { data, error } = await (await createClient()).rpc('confirm_cash_handover', { p_id: id });
  if (error) return fromDb(error);
  revalidatePath('/owner');
  revalidatePath('/owner/rent');
  return ok(`Confirmed ${data} ${data === 1 ? 'payment' : 'payments'}`);
}
