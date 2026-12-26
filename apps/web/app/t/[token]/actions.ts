'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { parseRupeesInput } from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { createAnonClient } from '@/lib/supabase/anon';
import { TOKEN_PATTERN } from '@/lib/tenant-view';
import { sendAlertsSoon } from '@/lib/wa/soon';

type State = ActionResult<string | undefined> | null;

const schema = z.object({
  token: z.string().regex(TOKEN_PATTERN),
  amount: z.string().transform((v, ctx) => {
    const p = parseRupeesInput(v);
    if (p === null) {
      ctx.addIssue({ code: 'custom', message: 'Enter the amount you paid' });
      return z.NEVER;
    }
    return p;
  }),
  upiRef: z
    .string()
    .transform((v) => v.replace(/\s/g, ''))
    .pipe(
      z.string().regex(/^[A-Za-z0-9]{6,35}$/, 'Enter the UPI reference number (usually 12 digits)'),
    ),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the day you paid'),
});

/** Tenant sends a UPI reference; it waits for the owner's OK (domain rule 7). */
export async function submitPayment(_prev: State, form: FormData): Promise<State> {
  const parsed = schema.safeParse(formObject(form));
  if (!parsed.success) {
    if (parsed.error.issues.some((i) => i.path[0] === 'token'))
      return fail('invalid_input', 'This link is not valid.');
    return fromZod(parsed.error);
  }
  const v = parsed.data;
  const { error } = await createAnonClient().rpc('tenant_submit_payment', {
    p_token: v.token,
    p_amount: v.amount,
    p_upi_ref: v.upiRef,
    p_paid_on: v.paidOn,
  });
  if (error) return fromDb(error);
  sendAlertsSoon();
  revalidatePath(`/t/${v.token}`);
  return ok('Sent. Your PG will confirm it soon.');
}
