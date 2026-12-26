'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { normalizeIndianPhone, PhoneError } from '@dwelldesk/core';
import { readIdFile, type CleanIdFile } from '@/lib/id-file';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { AMENITIES, ID_TYPE_KEYS, JOIN_TOKEN_PATTERN } from '@/lib/joining';
import { PRIVACY_NOTICE_VERSION } from '@/lib/privacy-notice';
import { RELATIONS } from '@/lib/residents';
import { getSession, requireOwner } from '@/lib/session';
import { createClient, type Supabase } from '@/lib/supabase/server';
import { sendAlertsSoon } from '@/lib/wa/soon';

type State<T = undefined> = ActionResult<T> | null;

export interface LinkMade {
  token: string;
  rent: number;
  name: string | null;
  phone: string | null;
  needsOk: boolean;
}

const rupees = (message: string) =>
  z
    .string()
    .transform((v) => v.replace(/[,\s₹]/g, ''))
    .pipe(z.string().regex(/^\d{1,7}$/, message))
    .transform((v) => Number(v) * 100);

function optionalPhone(
  raw: unknown,
): { ok: true; phone: string | null } | { ok: false; message: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, phone: null };
  try {
    return { ok: true, phone: normalizeIndianPhone(s) };
  } catch (e) {
    if (e instanceof PhoneError) return { ok: false, message: e.message };
    throw e;
  }
}

/** Owner or warden: fixed terms for an empty bed, held 48 hours (roadmap 1.7). */
export async function createBedLink(
  _prev: State<LinkMade>,
  form: FormData,
): Promise<State<LinkMade>> {
  const session = await getSession();
  if (!session?.context) return fail('forbidden', 'Please sign in again.');
  const raw = formObject(form);
  const parsed = z
    .object({
      bedId: z.uuid(),
      joinDate: z.iso.date('Pick the moving-in date'),
      rent: rupees('Enter the rent in rupees').refine((n) => n > 0, 'Enter the rent in rupees'),
      deposit: rupees('Enter the deposit in rupees, 0 if none'),
      amenity: z.array(z.enum(AMENITIES)).optional(),
      name: z.string().trim().max(120, 'The name is too long').optional(),
    })
    .safeParse({ ...raw, amenity: form.getAll('amenity') });
  if (!parsed.success) return fromZod(parsed.error);
  const phone = optionalPhone(raw.phone);
  if (!phone.ok) return fail('invalid_input', phone.message, { phone: phone.message });
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_bed_link', {
    p_bed_id: v.bedId,
    p_join_date: v.joinDate,
    p_monthly_rent: v.rent,
    p_deposit: v.deposit,
    p_amenities: v.amenity ?? [],
    p_full_name: v.name ?? '',
    p_phone: phone.phone ?? '',
  });
  if (error) return fromDb(error);
  // Made from an enquiry (1.9): the enquiry moves to Link sent.
  const enquiryId = z.uuid().safeParse(raw.enquiryId);
  if (enquiryId.success) {
    const { error: eErr } = await supabase.rpc('attach_enquiry_link', {
      p_id: enquiryId.data,
      p_link_token: data,
    });
    if (eErr) console.error(JSON.stringify({ msg: 'enquiry.attach_failed', code: eErr.code }));
    revalidatePath('/owner/enquiries');
    revalidatePath('/warden/enquiries');
  }
  const { data: made } = await supabase
    .from('invites')
    .select('needs_ok')
    .eq('bed_id', v.bedId)
    .is('revoked_at', null)
    .is('used_at', null)
    .maybeSingle();
  revalidatePath('/owner/beds');
  revalidatePath('/warden/beds');
  return ok({
    token: data,
    rent: v.rent,
    name: v.name || null,
    phone: phone.phone,
    needsOk: made?.needs_ok ?? false,
  });
}

/** Owner or warden: stop an open link; the bed is free again. */
export async function stopBedLink(bedId: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session?.context || !z.uuid().safeParse(bedId).success)
    return fail('forbidden', 'Please sign in again.');
  const supabase = await createClient();
  const { data } = await supabase
    .from('invites')
    .select('id')
    .eq('bed_id', bedId)
    .is('revoked_at', null)
    .is('used_at', null)
    .maybeSingle();
  if (data) {
    const { error } = await supabase.rpc('revoke_invite', { p_invite_id: data.id });
    if (error) return fromDb(error);
  }
  revalidatePath('/owner/beds');
  revalidatePath('/warden/beds');
  return ok(undefined);
}

async function upload(
  supabase: Supabase,
  slot: { doc_id: string; path: string },
  file: CleanIdFile,
) {
  // The storage policy accepts this one path only, for 30 minutes.
  const { error: upErr } = await supabase.storage.from('ids').upload(slot.path, file.bytes, {
    contentType: file.contentType,
    upsert: false,
  });
  if (upErr) {
    console.error(JSON.stringify({ msg: 'join.id_upload_failed' }));
    return;
  }
  const marked = await supabase.rpc('mark_join_id_uploaded', { p_doc_id: slot.doc_id });
  if (marked.error)
    console.error(JSON.stringify({ msg: 'join.id_mark_failed', code: marked.error.code }));
}

const slotSchema = z.object({ doc_id: z.uuid(), path: z.string() });

function phoneOf(
  raw: unknown,
  field: string,
): { ok: true; phone: string } | { ok: false; result: State } {
  try {
    return { ok: true, phone: normalizeIndianPhone(String(raw ?? '')) };
  } catch (e) {
    if (e instanceof PhoneError)
      return { ok: false, result: fail('invalid_input', e.message, { [field]: e.message }) };
    throw e;
  }
}

/** Tenant (signed in): details, family, ID and consent; the stay starts at once. */
export async function joinBed(_prev: State, form: FormData): Promise<State> {
  const raw = formObject(form);
  const parsed = z
    .object({
      token: z.string().regex(JOIN_TOKEN_PATTERN),
      name: z.string().trim().min(1, 'Enter your full name').max(120),
      work: z.string().trim().max(120).optional(),
      homeTown: z.string().trim().max(80).optional(),
      familyName: z.string().trim().min(1, 'Enter their name').max(120),
      relation: z.enum(RELATIONS, 'Pick how they are related to you'),
      docType: z.enum(ID_TYPE_KEYS, 'Pick your ID type'),
      agree: z.literal('yes', 'Please agree to the house rules'),
      consent: z.literal('yes', 'Please agree to continue'),
      whatsapp: z.literal('yes').optional(),
    })
    .safeParse(raw);
  if (!parsed.success) return fromZod(parsed.error);
  const phone = phoneOf(raw.phone, 'phone');
  if (!phone.ok) return phone.result;
  const familyPhone = phoneOf(raw.familyPhone, 'familyPhone');
  if (!familyPhone.ok) return familyPhone.result;
  const file = await readIdFile(form);
  if (!file.ok) return fail('invalid_input', file.message, { idFile: file.message });

  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('join_bed', {
    p_token: v.token,
    p_full_name: v.name,
    p_phone: phone.phone,
    p_work: v.work ?? '',
    p_home_town: v.homeTown ?? '',
    p_family_name: v.familyName,
    p_family_relation: v.relation,
    p_family_phone: familyPhone.phone,
    p_doc_type: v.docType,
    p_notice_version: PRIVACY_NOTICE_VERSION,
    p_accepted: true,
    p_whatsapp: v.whatsapp === 'yes',
  });
  if (error) {
    if (error.code === '42501') redirect(`/j/${v.token}?step=form`);
    if (error.code === '22023' && /family/i.test(error.message))
      return fail('invalid_input', error.message, { familyPhone: error.message });
    return fromDb(error);
  }
  sendAlertsSoon();
  await upload(supabase, slotSchema.parse(data), file.file);
  for (const p of [`/j/${v.token}`, '/owner', '/owner/beds', '/warden/beds', '/owner/approvals'])
    revalidatePath(p);
  redirect(`/j/${v.token}`);
}

/** Tenant: send the ID again when the first one didn't arrive. */
export async function resendJoinId(_prev: State, form: FormData): Promise<State> {
  const parsed = z
    .object({
      token: z.string().regex(JOIN_TOKEN_PATTERN),
      docType: z.enum(ID_TYPE_KEYS, 'Pick your ID type'),
    })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const file = await readIdFile(form);
  if (!file.ok) return fail('invalid_input', file.message, { idFile: file.message });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('resend_join_id', {
    p_token: parsed.data.token,
    p_doc_type: parsed.data.docType,
  });
  if (error) return fromDb(error);
  await upload(supabase, slotSchema.parse(data), file.file);
  revalidatePath(`/j/${parsed.data.token}`);
  redirect(`/j/${parsed.data.token}`);
}

/** Owner: approve or flag someone who joined through a link. */
export async function decideRate(decisionId: string, approve: boolean): Promise<ActionResult> {
  await requireOwner();
  if (!z.uuid().safeParse(decisionId).success) return fail('not_found', 'Not found.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('decide_rate', {
    p_decision_id: decisionId,
    p_approve: approve,
  });
  if (error) return fromDb(error);
  for (const p of ['/owner', '/owner/approvals', '/owner/rent', '/owner/beds']) revalidatePath(p);
  return ok(undefined);
}
