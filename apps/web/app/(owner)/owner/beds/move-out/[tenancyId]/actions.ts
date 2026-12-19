'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { parseRupeesInput } from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

type State = ActionResult<string | undefined> | null;

function refresh(tenancyId: string) {
  revalidatePath(`/owner/beds/move-out/${tenancyId}`);
  revalidatePath('/owner/beds');
  revalidatePath('/owner/rent');
  revalidatePath('/owner');
}

export async function confirmNotice(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = z
    .object({ tenancyId: z.uuid(), date: z.iso.date('Pick a date') })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_move_out', {
    p_tenancy_id: parsed.data.tenancyId,
    p_date: parsed.data.date,
  });
  if (error) return fromDb(error);
  refresh(parsed.data.tenancyId);
  return ok('Leaving date saved');
}

export async function dismissNotice(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = z.object({ tenancyId: z.uuid() }).safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('dismiss_notice_request', {
    p_tenancy_id: parsed.data.tenancyId,
  });
  if (error) return fromDb(error);
  refresh(parsed.data.tenancyId);
  return ok('Notice dismissed');
}

export async function settleMoveOut(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const tenancyId = String(form.get('tenancyId') ?? '');
  if (!z.uuid().safeParse(tenancyId).success) return fail('invalid_input', 'Resident not found.');
  const reasons = form.getAll('reason').map((v) => String(v).trim());
  const amounts = form.getAll('amount').map((v) => String(v).trim());
  const deductions: { description: string; amount: number }[] = [];
  for (let i = 0; i < reasons.length; i++) {
    const reason = reasons[i] ?? '';
    const raw = amounts[i] ?? '';
    if (reason === '' && raw === '') continue;
    const amount = parseRupeesInput(raw);
    if (!reason) return fail('invalid_input', `Deduction ${i + 1}: say what it is for.`);
    if (amount === null || amount <= 0 || amount % 100 !== 0)
      return fail('invalid_input', `Deduction ${i + 1}: enter an amount in whole rupees.`);
    deductions.push({ description: reason.slice(0, 120), amount });
  }
  const method = String(form.get('refundMethod') ?? 'none');
  const supabase = await createClient();
  const { error } = await supabase.rpc('settle_move_out', {
    p_tenancy_id: tenancyId,
    p_deductions: deductions,
    p_refund_method: method,
    p_refund_ref: String(form.get('refundRef') ?? ''),
  });
  if (error) return fromDb(error);
  refresh(tenancyId);
  return ok('Move-out settled');
}
