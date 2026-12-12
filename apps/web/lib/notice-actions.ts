'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { createAnonClient } from '@/lib/supabase/anon';
import { TOKEN_PATTERN } from '@/lib/tenant-view';

type State = ActionResult<string | undefined> | null;

/** Tenant link: ask to leave on a date. The owner confirms it. */
export async function giveNotice(_prev: State, form: FormData): Promise<State> {
  const parsed = z
    .object({ token: z.string().regex(TOKEN_PATTERN), date: z.iso.date('Pick your last day') })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const { error } = await createAnonClient().rpc('tenant_give_notice', {
    p_token: parsed.data.token,
    p_leaving_on: parsed.data.date,
  });
  if (error) return fromDb(error);
  revalidatePath(`/t/${parsed.data.token}`);
  revalidatePath('/owner');
  return ok('Sent. Your PG will confirm.');
}

export async function withdrawNotice(_prev: State, form: FormData): Promise<State> {
  const parsed = z.object({ token: z.string().regex(TOKEN_PATTERN) }).safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const { error } = await createAnonClient().rpc('tenant_withdraw_notice', {
    p_token: parsed.data.token,
  });
  if (error) return fromDb(error);
  revalidatePath(`/t/${parsed.data.token}`);
  revalidatePath('/owner');
  return ok('Notice withdrawn');
}
