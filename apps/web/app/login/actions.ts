'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { normalizeIndianPhone, PhoneError } from '@dwelldesk/core';
import { fail, ok, type ActionResult } from '@/lib/action';
import { createClient } from '@/lib/supabase/server';

export type LoginState = ActionResult<{ phone: string }> | null;

function authError(status: number | undefined, fallback: string): ActionResult<never> {
  if (status === 429)
    return fail('rate_limited', 'Too many tries. Wait a few minutes and try again.');
  return fail('auth_failed', fallback);
}

export async function sendCode(_prev: LoginState, form: FormData): Promise<LoginState> {
  let phone: string;
  try {
    phone = normalizeIndianPhone(String(form.get('phone') ?? ''));
  } catch (e) {
    if (e instanceof PhoneError) return fail('invalid_phone', e.message, { phone: e.message });
    throw e;
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({ phone, options: { channel: 'sms' } });
  if (error) return authError(error.status, "We couldn't send the code. Please try again.");
  return ok({ phone });
}

const verifySchema = z.object({
  phone: z.string().regex(/^\+91[6-9]\d{9}$/),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

export async function verifyCode(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = verifySchema.safeParse({
    phone: form.get('phone'),
    code: String(form.get('code') ?? '').replace(/\s/g, ''),
  });
  if (!parsed.success) {
    return fail('invalid_code', 'Enter the 6-digit code', { code: 'Enter the 6-digit code' });
  }
  const { phone, code } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' });
  if (error) {
    if (error.status === 429) return authError(429, '');
    const message = "That code didn't match or has expired.";
    return fail('invalid_code', message, { code: message });
  }

  // Join any PG that invited this number (roadmap 1.2). Idempotent.
  const { error: acceptError } = await supabase.rpc('accept_staff_invites');
  if (acceptError)
    console.error(JSON.stringify({ msg: 'invites.accept_failed', code: acceptError.code }));

  redirect('/');
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}
