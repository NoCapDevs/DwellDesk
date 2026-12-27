'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { readIdFile } from '@/lib/id-file';
import { createAnonClient } from '@/lib/supabase/anon';
import { TOKEN_PATTERN } from '@/lib/tenant-view';
import { sendAlertsSoon } from '@/lib/wa/soon';

/**
 * What a resident sends for a bill: a screenshot, or "I paid in cash". Never an amount.
 * Spec: docs/specs/2026-12-27-rent-proof/spec.md
 */
const BAD_LINK = fail('invalid_input', 'This link is not valid.');
const link = z.object({ token: z.string().regex(TOKEN_PATTERN), invoiceId: z.uuid() });
const slot = z.object({ proof_id: z.uuid(), path: z.string() });

function sent(token: string): ActionResult<string> {
  sendAlertsSoon();
  revalidatePath(`/t/${token}`);
  revalidatePath('/me');
  return ok('Sent');
}

/** One screenshot goes to private storage. It counts once `sendProof` names it. */
export async function uploadProof(form: FormData): Promise<ActionResult<string>> {
  const v = link.safeParse({ token: form.get('token'), invoiceId: form.get('invoiceId') });
  if (!v.success) return BAD_LINK;
  const file = await readIdFile(form, 'proof');
  if (!file.ok) return fail('invalid_input', file.message);
  const anon = createAnonClient();
  const { data, error } = await anon.rpc('tenant_proof_slot', {
    p_token: v.data.token,
    p_invoice_id: v.data.invoiceId,
  });
  if (error) return fromDb(error);
  const place = slot.parse(data);
  // The storage policy accepts this one path only, for 30 minutes.
  const { error: upErr } = await anon.storage.from('proofs').upload(place.path, file.file.bytes, {
    contentType: file.file.contentType,
    upsert: false,
  });
  if (upErr) {
    console.error(JSON.stringify({ msg: 'proof.upload_failed' }));
    return fail('internal', 'The screenshot did not arrive. Please try again.');
  }
  return ok(place.proof_id);
}

export async function sendProof(token: string, proofIds: string[]): Promise<ActionResult<string>> {
  const ids = z.array(z.uuid()).min(1).max(3).safeParse(proofIds);
  if (!TOKEN_PATTERN.test(token) || !ids.success) return BAD_LINK;
  const { error } = await createAnonClient().rpc('tenant_send_proof', {
    p_token: token,
    p_proof_ids: ids.data,
  });
  return error ? fromDb(error) : sent(token);
}

export async function paidCash(token: string, invoiceId: string): Promise<ActionResult<string>> {
  const v = link.safeParse({ token, invoiceId });
  if (!v.success) return BAD_LINK;
  const { error } = await createAnonClient().rpc('tenant_paid_cash', {
    p_token: v.data.token,
    p_invoice_id: v.data.invoiceId,
  });
  return error ? fromDb(error) : sent(token);
}

export async function cashIsWrong(token: string, invoiceId: string): Promise<ActionResult<string>> {
  const v = link.safeParse({ token, invoiceId });
  if (!v.success) return BAD_LINK;
  const { error } = await createAnonClient().rpc('tenant_cash_wrong', {
    p_token: v.data.token,
    p_invoice_id: v.data.invoiceId,
  });
  return error ? fromDb(error) : sent(token);
}
