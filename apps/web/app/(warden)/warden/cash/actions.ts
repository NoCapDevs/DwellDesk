'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { parseRupeesInput } from '@dwelldesk/core';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { sendAlertsSoon } from '@/lib/wa/soon';

/**
 * The warden records cash and answers flags; only the owner approves (domain rule 7).
 * Spec: docs/specs/2026-12-27-rent-proof/spec.md
 */
const cash = z.string().transform((v, ctx) => {
  const p = v.trim() === '0' ? 0 : parseRupeesInput(v);
  if (p === null || p % 100 !== 0) {
    ctx.addIssue({ code: 'custom', message: 'Enter the cash in whole rupees' });
    return z.NEVER;
  }
  return p;
});
const first = (e: z.ZodError, or: string) => fail('invalid_input', e.issues[0]?.message ?? or);

function sent(): ActionResult<string | undefined> {
  sendAlertsSoon();
  revalidatePath('/warden/cash');
  revalidatePath('/warden/rent');
  revalidatePath('/warden');
  return ok(undefined);
}

/** All the cash they got for this bill; 0 removes the entry. `was`: what the page showed. */
export async function recordCash(
  invoiceId: string,
  amount: string,
  was: number,
): Promise<ActionResult<string | undefined>> {
  await requireWarden();
  const v = z
    .object({ invoiceId: z.uuid('Pick a resident'), amount: cash, was: z.number().int() })
    .safeParse({ invoiceId, amount, was });
  if (!v.success) return first(v.error, 'Enter the cash you got');
  const { error } = await (
    await createClient()
  ).rpc('warden_record_cash', {
    p_invoice_id: v.data.invoiceId,
    p_amount: v.data.amount,
    p_was: v.data.was,
  });
  return error ? fromDb(error) : sent();
}

/** What the resident said about a flag. `total`: all the cash for the bill, when they took more. */
export async function replyToFlag(
  requestId: string,
  note: string,
  closed: boolean,
  total: string | null,
): Promise<ActionResult<string | undefined>> {
  await requireWarden();
  const v = z
    .object({
      requestId: z.uuid(),
      note: z.string().trim().min(1, 'Write what happened').max(500),
      closed: z.boolean('Choose Closed or Not yet'),
      total: cash.nullable(),
    })
    .safeParse({ requestId, note, closed, total });
  if (!v.success) return first(v.error, 'Write what happened');
  const { error } = await (
    await createClient()
  ).rpc('warden_reply', {
    p_request_id: v.data.requestId,
    p_note: v.data.note,
    p_closed: v.data.closed,
    ...(v.data.total === null ? {} : { p_cash: v.data.total }),
  });
  return error ? fromDb(error) : sent();
}
