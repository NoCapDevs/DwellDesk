'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { normalizeIndianPhone, PhoneError } from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, type ActionResult } from '@/lib/action';
import { readIdFile } from '@/lib/id-file';
import { ID_TYPE_KEYS } from '@/lib/joining';
import { PRIVACY_NOTICE_VERSION } from '@/lib/privacy-notice';
import { RELATIONS, RESIDENTS_TOKEN } from '@/lib/residents';
import { createClient } from '@/lib/supabase/server';

type State = ActionResult | null;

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

/** A resident already living at the PG sends their details through the residents' link. */
export async function submitClaim(_prev: State, form: FormData): Promise<State> {
  const raw = formObject(form);
  const parsed = z
    .object({
      token: z.string().regex(RESIDENTS_TOKEN),
      bedId: z.uuid('Pick your room and bed'),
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
  const { data, error } = await supabase.rpc('submit_residents_claim', {
    p_token: v.token,
    p_bed_id: v.bedId,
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
    if (error.code === '42501') redirect(`/r/${v.token}?step=form`);
    if (error.code === '22023' && /family/i.test(error.message))
      return fail('invalid_input', error.message, { familyPhone: error.message });
    return fromDb(error);
  }
  const slot = z.object({ doc_id: z.uuid(), path: z.string() }).parse(data);
  // The storage policy accepts this one path only, for 30 minutes.
  const { error: upErr } = await supabase.storage.from('ids').upload(slot.path, file.file.bytes, {
    contentType: file.file.contentType,
    upsert: false,
  });
  if (!upErr) {
    const marked = await supabase.rpc('mark_claim_id_uploaded', { p_doc_id: slot.doc_id });
    if (marked.error)
      console.error(JSON.stringify({ msg: 'claim.id_mark_failed', code: marked.error.code }));
  } else {
    console.error(JSON.stringify({ msg: 'claim.id_upload_failed' }));
  }
  revalidatePath(`/r/${v.token}`);
  revalidatePath('/owner/residents');
  revalidatePath('/warden/residents');
  redirect(`/r/${v.token}`);
}
