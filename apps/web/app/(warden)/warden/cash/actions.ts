'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { parseRupeesInput } from '@dwelldesk/core';
import { formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { sendAlertsSoon } from '@/lib/wa/soon';

/** Warden records money received; it waits for the owner's OK (domain rule 7). */
type State = ActionResult<string | undefined> | null;

const schema = z
  .object({
    tenancyId: z.uuid('Pick a resident'),
    amount: z.string().transform((v, ctx) => {
      const p = parseRupeesInput(v);
      if (p === null) {
        ctx.addIssue({ code: 'custom', message: 'Enter the amount received' });
        return z.NEVER;
      }
      return p;
    }),
    method: z.enum(['cash', 'upi'], 'Choose cash or UPI'),
    upiRef: z.string().optional().default(''),
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
    note: z.string().max(200).optional().default(''),
  })
  .refine((v) => v.method === 'cash' || /^[A-Za-z0-9]{6,35}$/.test(v.upiRef.replace(/\s/g, '')), {
    path: ['upiRef'],
    message: 'Enter the UPI reference number (usually 12 digits)',
  });

export async function recordCash(_prev: State, form: FormData): Promise<State> {
  await requireWarden();
  const parsed = schema.safeParse(formObject(form));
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
  if (error) return fromDb(error);
  sendAlertsSoon();
  revalidatePath('/warden/cash');
  return ok('Sent to the owner for OK');
}
