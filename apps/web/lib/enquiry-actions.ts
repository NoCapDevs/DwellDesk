'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { normalizeIndianPhone, PhoneError } from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { ENQUIRY_TOKEN_PATTERN } from '@/lib/enquiries';
import { getSession } from '@/lib/session';
import { createAnonClient } from '@/lib/supabase/anon';
import { createClient } from '@/lib/supabase/server';

type State = ActionResult<string | undefined> | null;

/** Public desk QR page: I'm interested (no account). */
export async function submitEnquiry(_prev: State, form: FormData): Promise<State> {
  const raw = formObject(form);
  const parsed = z
    .object({
      token: z.string().regex(ENQUIRY_TOKEN_PATTERN),
      name: z.string().trim().min(1, 'Enter your name').max(120, 'The name is too long'),
      beds: z.union([z.literal('any'), z.string().regex(/^\d{1,2}$/)], 'Pick a room type'),
      month: z.string().regex(/^\d{4}-\d{2}-01$/, 'Pick the month you want to move in'),
      visit: z.enum(['morning', 'afternoon', 'evening'], 'Pick a time to visit'),
      optIn: z.literal('on').optional(),
    })
    .safeParse(raw);
  let phone: string | null = null;
  let phoneError: string | null = null;
  try {
    phone = normalizeIndianPhone(String(raw.phone ?? ''));
  } catch (e) {
    if (!(e instanceof PhoneError)) throw e;
    phoneError = e.message;
  }
  if (!parsed.success) {
    const r = fromZod(parsed.error);
    if (phoneError && !r.ok) r.fieldErrors = { ...r.fieldErrors, phone: phoneError };
    return r;
  }
  if (!phone) return fail('invalid_input', phoneError!, { phone: phoneError! });
  const v = parsed.data;
  const { error } = await createAnonClient().rpc('submit_enquiry', {
    p_token: v.token,
    p_full_name: v.name,
    p_phone: phone,
    // "Any" room type is null; the generated types do not know SQL arguments can be null.
    p_beds_per_room: (v.beds === 'any' ? null : Number(v.beds)) as number,
    p_move_in_month: v.month,
    p_visit_time: v.visit,
    p_opt_in: v.optIn === 'on',
  });
  if (error) return fromDb(error);
  return ok(v.name.split(/\s+/)[0]);
}

/** Owner or the PG's warden: move an enquiry along. */
export async function setEnquiryStatus(_prev: State, form: FormData): Promise<State> {
  const session = await getSession();
  if (!session?.context) return fail('forbidden', 'Please sign in again.');
  const parsed = z
    .object({
      id: z.uuid(),
      status: z.enum(['new', 'visit_fixed', 'visited', 'closed']),
      visitOn: z.iso.date('Pick the visit date').optional(),
    })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const { id, status, visitOn } = parsed.data;
  const { error } = await (
    await createClient()
  ).rpc('set_enquiry_status', {
    p_id: id,
    p_status: status,
    ...(visitOn ? { p_visit_on: visitOn } : {}),
  });
  if (error) return fromDb(error);
  revalidatePath('/owner/enquiries');
  revalidatePath('/warden/enquiries');
  revalidatePath('/owner');
  return ok(
    { visit_fixed: 'Visit fixed', visited: 'Marked visited', closed: 'Closed', new: 'Reopened' }[
      status
    ],
  );
}
