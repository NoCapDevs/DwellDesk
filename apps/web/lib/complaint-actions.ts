'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { getSession } from '@/lib/session';
import { createAnonClient } from '@/lib/supabase/anon';
import { createClient } from '@/lib/supabase/server';
import { TOKEN_PATTERN } from '@/lib/tenant-view';
import { sendAlertsSoon } from '@/lib/wa/soon';
import { CATEGORY_KEYS } from '@/lib/complaints';

type State = ActionResult<string | undefined> | null;
const category = z.enum(CATEGORY_KEYS, 'Pick what it is about');
const note = (max: number) =>
  z.string().trim().min(1, 'Say what is wrong').max(max, `Keep it under ${max} characters`);

function refreshStaff() {
  revalidatePath('/warden/complaints');
  revalidatePath('/owner/complaints');
  revalidatePath('/owner');
}

/** Staff (owner or warden): RLS and the function check the building. */
export async function updateComplaint(_prev: State, form: FormData): Promise<State> {
  if (!(await getSession())?.context) return null;
  const parsed = z
    .object({
      id: z.uuid(),
      status: z.enum(['open', 'in_progress', 'fixed']),
      note: z.string().max(300).optional().default(''),
    })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('update_complaint', {
    p_complaint_id: parsed.data.id,
    p_status: parsed.data.status,
    p_note: parsed.data.note,
  });
  if (error) return fromDb(error);
  refreshStaff();
  return ok(
    parsed.data.status === 'fixed'
      ? 'Marked fixed'
      : parsed.data.status === 'in_progress'
        ? 'Work started'
        : 'Reopened',
  );
}

export async function logComplaint(_prev: State, form: FormData): Promise<State> {
  if (!(await getSession())?.context) return null;
  const parsed = z
    .object({ tenancyId: z.uuid('Pick a resident'), category, note: note(500) })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('staff_raise_complaint', {
    p_tenancy_id: parsed.data.tenancyId,
    p_category: parsed.data.category,
    p_note: parsed.data.note,
  });
  if (error) return fromDb(error);
  sendAlertsSoon();
  refreshStaff();
  return ok('Complaint logged');
}

/** Tenant link actions: the token is the only credential. */
export async function raiseComplaint(_prev: State, form: FormData): Promise<State> {
  const parsed = z
    .object({ token: z.string().regex(TOKEN_PATTERN), category, note: note(500) })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const { error } = await createAnonClient().rpc('tenant_raise_complaint', {
    p_token: parsed.data.token,
    p_category: parsed.data.category,
    p_note: parsed.data.note,
  });
  if (error) return fromDb(error);
  revalidatePath(`/t/${parsed.data.token}`);
  sendAlertsSoon();
  refreshStaff();
  return ok('Sent. Your warden will look at it.');
}

export async function reopenComplaint(_prev: State, form: FormData): Promise<State> {
  const parsed = z
    .object({ token: z.string().regex(TOKEN_PATTERN), id: z.uuid(), note: note(300) })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const { error } = await createAnonClient().rpc('tenant_reopen_complaint', {
    p_token: parsed.data.token,
    p_complaint_id: parsed.data.id,
    p_note: parsed.data.note,
  });
  if (error) return fromDb(error);
  revalidatePath(`/t/${parsed.data.token}`);
  refreshStaff();
  return ok('Reopened. Your warden will look again.');
}
