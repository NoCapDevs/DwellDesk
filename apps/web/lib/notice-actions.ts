'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { rateLimitMessage } from '@/lib/auth-errors';
import { NOTICE_CODE_SENT } from '@/lib/notice';
import { createClient } from '@/lib/supabase/server';
import { createAnonClient } from '@/lib/supabase/anon';
import { TOKEN_PATTERN } from '@/lib/tenant-view';
import { sendAlertsSoon } from '@/lib/wa/soon';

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
  sendAlertsSoon();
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

/**
 * Signed-in resident (/me): giving notice needs a fresh 6-digit code to their email (step-up).
 * The first call sends the code; the second checks it and sends the notice.
 */
export async function giveNoticeWithCode(_prev: State, form: FormData): Promise<State> {
  const parsed = z
    .object({
      token: z.string().regex(TOKEN_PATTERN),
      date: z.iso.date('Pick your last day'),
      code: z.string().trim().optional(),
    })
    .safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return fail('forbidden', 'Please sign in again.');

  const code = parsed.data.code ?? '';
  if (!code) {
    const { error } = await supabase.auth.signInWithOtp({
      email: user.email,
      options: { shouldCreateUser: false },
    });
    if (error?.status === 429) return fail('rate_limited', rateLimitMessage(error));
    if (error) {
      console.error(JSON.stringify({ msg: 'notice.code_send_failed', code: error.code }));
      return fail('internal', 'We couldn’t send the code. Please try again in a minute.');
    }
    return ok(NOTICE_CODE_SENT);
  }
  if (!/^\d{6}$/.test(code))
    return fail('invalid_input', 'Enter the 6-digit code', { code: 'Enter the 6-digit code' });
  const { data, error } = await supabase.auth.verifyOtp({
    email: user.email,
    token: code,
    type: 'email',
  });
  if (error || data.user?.id !== user.id) {
    const message = 'That code isn’t right or has expired. Check your email and try again.';
    return fail('invalid_input', message, { code: message });
  }

  const { error: nErr } = await createAnonClient().rpc('tenant_give_notice', {
    p_token: parsed.data.token,
    p_leaving_on: parsed.data.date,
  });
  if (nErr) return fromDb(nErr);
  sendAlertsSoon();
  revalidatePath('/me');
  revalidatePath('/owner');
  return ok('Sent. Your PG will confirm.');
}
