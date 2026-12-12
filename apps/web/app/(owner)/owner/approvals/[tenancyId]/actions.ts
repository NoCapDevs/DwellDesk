'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { businessToday } from '@/lib/bed-board';
import { createDueBills, findDueBills } from '@/lib/rent';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

type State = ActionResult<string | undefined> | null;

function refresh(tenancyId: string) {
  revalidatePath(`/owner/approvals/${tenancyId}`);
  revalidatePath('/owner/approvals');
  revalidatePath('/owner/beds');
  revalidatePath('/owner/rent');
  revalidatePath('/owner');
}

/** Logs the view (audit) first; only then can a 5-minute link be signed (storage policy). */
export async function viewId(docId: string): Promise<ActionResult<{ url: string }>> {
  await requireOwner();
  if (!z.uuid().safeParse(docId).success) return fail('invalid_input', 'ID not found.');
  const supabase = await createClient();
  const { data: path, error } = await supabase.rpc('log_id_view', { p_doc_id: docId });
  if (error) return fromDb(error);
  const { data, error: signErr } = await supabase.storage.from('ids').createSignedUrl(path, 300);
  if (signErr || !data) return fail('internal', 'Could not open the ID. Try again.');
  return ok({ url: data.signedUrl });
}

const rupees = (message: string) =>
  z
    .string()
    .transform((v) => v.replace(/[,\s₹]/g, ''))
    .pipe(z.string().regex(/^\d{1,7}$/, message))
    .transform((v) => Number(v) * 100);

export async function approve(_prev: State, form: FormData): Promise<State> {
  const ctx = await requireOwner();
  const parsed = z
    .object({
      tenancyId: z.uuid(),
      rent: rupees('Enter the monthly rent in rupees').refine(
        (n) => n > 0,
        'Enter the monthly rent in rupees',
      ),
      deposit: z
        .string()
        .optional()
        .transform((v) => (v ?? '').replace(/[,\s₹]/g, '') || '0')
        .pipe(z.string().regex(/^\d{1,7}$/, 'Enter the deposit in rupees'))
        .transform((v) => Number(v) * 100),
    })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('approve_tenancy', {
    p_tenancy_id: v.tenancyId,
    p_monthly_rent: v.rent,
    p_deposit: v.deposit,
  });
  if (error) return fromDb(error);
  // The first (pro-rata) rent bill, for this tenant only.
  if (ctx.current) {
    const today = businessToday();
    const due = await findDueBills(supabase, ctx.current.id, today);
    if (due.ready) {
      await createDueBills(
        supabase,
        { ...due, bills: due.bills.filter((b) => b.tenancyId === v.tenancyId), lateFees: [] },
        today,
      );
    }
  }
  refresh(v.tenancyId);
  return ok('Approved');
}

export async function askForNewId(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = z
    .object({
      tenancyId: z.uuid(),
      reason: z.string().trim().min(1, 'Say what is wrong with the ID').max(200),
    })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('request_id_reupload', {
    p_tenancy_id: parsed.data.tenancyId,
    p_reason: parsed.data.reason,
  });
  if (error) return fromDb(error);
  refresh(parsed.data.tenancyId);
  return ok('Asked for a new ID');
}

export async function cancelApplication(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = z.object({ tenancyId: z.uuid() }).safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_application', {
    p_tenancy_id: parsed.data.tenancyId,
  });
  if (error) return fromDb(error);
  refresh(parsed.data.tenancyId);
  return ok('Cancelled. The bed is free again.');
}
