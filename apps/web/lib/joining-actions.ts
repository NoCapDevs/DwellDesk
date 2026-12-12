'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  normalizeIndianPhone,
  PhoneError,
  sanitizeIdFile,
  type SanitizeResult,
} from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { ID_TYPE_KEYS, JOIN_TOKEN_PATTERN } from '@/lib/joining';
import { PRIVACY_NOTICE_VERSION } from '@/lib/privacy-notice';
import { getSession } from '@/lib/session';
import { createAnonClient } from '@/lib/supabase/anon';
import { createClient } from '@/lib/supabase/server';

type State<T = string | undefined> = ActionResult<T> | null;

const amount = z
  .string()
  .optional()
  .transform((v) => (v ?? '').replace(/[,\s₹]/g, ''))
  .pipe(z.string().regex(/^\d{0,7}$/, 'Enter rupees, like 9000'))
  .transform((v) => (v === '' ? null : Number(v) * 100));

/** Staff (owner or warden of the building): a joining link for a bed. The database checks the role. */
export async function createInvite(
  _prev: State<{ token: string }>,
  form: FormData,
): Promise<State<{ token: string }>> {
  const session = await getSession();
  if (!session?.context) return fail('forbidden', 'Please sign in again.');
  const parsed = z
    .object({
      bedId: z.uuid(),
      joinDate: z.iso.date('Pick the joining date'),
      rent: amount,
      deposit: amount,
    })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_invite', {
    p_bed_id: v.bedId,
    p_join_date: v.joinDate,
    ...(v.rent !== null ? { p_monthly_rent: v.rent } : {}),
    ...(v.deposit !== null ? { p_deposit: v.deposit } : {}),
  });
  if (error) return fromDb(error);
  revalidatePath('/owner/beds');
  revalidatePath('/warden/beds');
  return ok({ token: data });
}

const FILE_ERRORS: Record<Exclude<SanitizeResult, { ok: true }>['reason'], string> = {
  empty: 'Add a photo of your ID.',
  too_large: 'The file is over 5 MB. Take a photo instead.',
  unsupported: 'Use a photo (JPG or PNG) or a PDF.',
  damaged: 'That file could not be read. Take a new photo.',
};

async function readFile(
  form: FormData,
): Promise<
  { ok: true; file: Extract<SanitizeResult, { ok: true }> } | { ok: false; message: string }
> {
  const file = form.get('idFile');
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, message: FILE_ERRORS.empty };
  if (file.size > 5 * 1024 * 1024) return { ok: false, message: FILE_ERRORS.too_large };
  const result = sanitizeIdFile(new Uint8Array(await file.arrayBuffer()));
  return result.ok
    ? { ok: true, file: result }
    : { ok: false, message: FILE_ERRORS[result.reason] };
}

/** Stores the cleaned bytes in the slot the database issued, then confirms it. Anon key only. */
async function storeInSlot(
  token: string,
  slot: { doc_id: string; path: string },
  file: Extract<SanitizeResult, { ok: true }>,
) {
  const anon = createAnonClient();
  const { error: upErr } = await anon.storage.from('ids').upload(slot.path, file.bytes, {
    contentType: file.contentType,
    upsert: false,
  });
  if (upErr) return fail('internal', 'Your ID did not upload. Please try again.');
  const { error } = await anon.rpc('mark_id_uploaded', { p_token: token, p_doc_id: slot.doc_id });
  if (error) return fromDb(error);
  return null;
}

const slotSchema = z.object({ doc_id: z.uuid(), path: z.string() });

/** Tenant: step 3 sends details, consent and the ID file together. */
export async function submitJoining(_prev: State, form: FormData): Promise<State> {
  const raw = formObject(form);
  let phone: string;
  try {
    phone = normalizeIndianPhone(String(raw.phone ?? ''));
  } catch (e) {
    if (e instanceof PhoneError) return fail('invalid_input', e.message, { phone: e.message });
    throw e;
  }
  const parsed = z
    .object({
      token: z.string().regex(JOIN_TOKEN_PATTERN),
      name: z.string().trim().min(1, 'Enter your full name').max(120),
      email: z.union([z.literal(''), z.email('Enter a valid email address')]).optional(),
      docType: z.enum(ID_TYPE_KEYS, 'Pick your ID type'),
      accepted: z.literal('yes', 'Please agree to continue'),
    })
    .safeParse(raw);
  if (!parsed.success) return fromZod(parsed.error);
  const file = await readFile(form);
  if (!file.ok) return fail('invalid_input', file.message, { idFile: file.message });

  const v = parsed.data;
  const anon = createAnonClient();
  const { data, error } = await anon.rpc('submit_joining', {
    p_token: v.token,
    p_full_name: v.name,
    p_phone: phone,
    p_email: v.email ?? '',
    p_doc_type: v.docType,
    p_notice_version: PRIVACY_NOTICE_VERSION,
    p_accepted: true,
  });
  if (error) return fromDb(error);
  const failed = await storeInSlot(v.token, slotSchema.parse(data), file.file);
  revalidatePath(`/j/${v.token}`);
  revalidatePath('/owner');
  return failed ?? ok('Sent to your PG');
}

/** Tenant: a new ID after the owner asked for one (or if the first upload failed). */
export async function reuploadId(_prev: State, form: FormData): Promise<State> {
  const parsed = z
    .object({
      token: z.string().regex(JOIN_TOKEN_PATTERN),
      docType: z.enum(ID_TYPE_KEYS, 'Pick your ID type'),
    })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const file = await readFile(form);
  if (!file.ok) return fail('invalid_input', file.message, { idFile: file.message });
  const { data, error } = await createAnonClient().rpc('id_upload_slot', {
    p_token: parsed.data.token,
    p_doc_type: parsed.data.docType,
  });
  if (error) return fromDb(error);
  const failed = await storeInSlot(parsed.data.token, slotSchema.parse(data), file.file);
  revalidatePath(`/j/${parsed.data.token}`);
  revalidatePath('/owner');
  return failed ?? ok('Sent to your PG');
}
