'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { normalizeIndianPhone, PhoneError } from '@dwelldesk/core';
import { fail, ok, type ActionResult } from '@/lib/action';
import { PHONE_SIGN_IN_ENABLED } from '@/lib/auth-config';
import { rateLimitMessage, type AuthErrorLike } from '@/lib/auth-errors';
import { createClient } from '@/lib/supabase/server';

/** Where the code was sent: an Indian mobile (+91…) or an email (spec 2026-12-12-email-sign-in). */
export type CodeTarget = { channel: 'phone'; phone: string } | { channel: 'email'; email: string };
export type LoginState = ActionResult<CodeTarget> | null;

const EMAIL_ERROR = 'Enter a valid email address';
const emailSchema = z.string().trim().toLowerCase().pipe(z.email(EMAIL_ERROR).max(254));

function authError(
  error: AuthErrorLike,
  step: 'send' | 'verify',
  fallback: string,
): ActionResult<never> {
  if (error.status === 429) {
    // Which limit, never who: no email or phone in logs.
    console.warn(JSON.stringify({ msg: 'auth.rate_limited', step, code: error.code ?? null }));
    return fail('rate_limited', rateLimitMessage(error));
  }
  // Why it failed, never who: Supabase's messages here name no address.
  console.error(
    JSON.stringify({
      msg: 'auth.failed',
      step,
      status: error.status ?? null,
      code: error.code ?? null,
      detail: error.message ?? null,
    }),
  );
  return fail('auth_failed', fallback);
}

export async function sendCode(_prev: LoginState, form: FormData): Promise<LoginState> {
  const supabase = await createClient();

  if (form.get('channel') === 'email') {
    const parsed = emailSchema.safeParse(String(form.get('email') ?? ''));
    if (!parsed.success) return fail('invalid_email', EMAIL_ERROR, { email: EMAIL_ERROR });
    const email = parsed.data;
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    if (error) return authError(error, 'send', "We couldn't send the code. Please try again.");
    return ok({ channel: 'email', email });
  }

  if (!PHONE_SIGN_IN_ENABLED) return fail('phone_disabled', 'Sign in with your email for now.');
  let phone: string;
  try {
    phone = normalizeIndianPhone(String(form.get('phone') ?? ''));
  } catch (e) {
    if (e instanceof PhoneError) return fail('invalid_phone', e.message, { phone: e.message });
    throw e;
  }
  const { error } = await supabase.auth.signInWithOtp({ phone, options: { channel: 'sms' } });
  if (error) return authError(error, 'send', "We couldn't send the code. Please try again.");
  return ok({ channel: 'phone', phone });
}

const codeSchema = z.string().regex(/^\d{6}$/);
const phoneSchema = z.string().regex(/^\+91[6-9]\d{9}$/);

export async function verifyCode(_prev: LoginState, form: FormData): Promise<LoginState> {
  const code = codeSchema.safeParse(String(form.get('code') ?? '').replace(/\s/g, ''));
  if (!code.success) {
    return fail('invalid_code', 'Enter the 6-digit code', { code: 'Enter the 6-digit code' });
  }

  const supabase = await createClient();
  let error: AuthErrorLike | null;
  if (form.get('channel') === 'email') {
    const email = emailSchema.safeParse(String(form.get('email') ?? ''));
    if (!email.success) return fail('invalid_email', EMAIL_ERROR);
    ({ error } = await supabase.auth.verifyOtp({
      email: email.data,
      token: code.data,
      type: 'email',
    }));
  } else {
    if (!PHONE_SIGN_IN_ENABLED) return fail('phone_disabled', 'Sign in with your email for now.');
    const phone = phoneSchema.safeParse(form.get('phone'));
    if (!phone.success) return fail('invalid_phone', 'Enter a 10-digit Indian mobile number');
    ({ error } = await supabase.auth.verifyOtp({
      phone: phone.data,
      token: code.data,
      type: 'sms',
    }));
  }
  if (error) {
    if (error.status === 429) return authError(error, 'verify', '');
    const message = "That code didn't match or has expired.";
    return fail('invalid_code', message, { code: message });
  }

  // Join any PG that invited this number or email (roadmap 1.2). Idempotent.
  const { error: acceptError } = await supabase.rpc('accept_staff_invites');
  if (acceptError)
    console.error(JSON.stringify({ msg: 'invites.accept_failed', code: acceptError.code }));

  // Creating an owner account goes on to the details form, or to "you already have an
  // account". Otherwise the account decides where to land (/ routes it).
  // Someone signing in from a link we sent goes straight back to it.
  const next = form.get('next');
  if (typeof next === 'string' && RESIDENTS_NEXT.test(next)) redirect(next);
  redirect(form.get('intent') === 'owner' ? '/welcome?as=owner' : '/');
}

const RESIDENTS_NEXT =
  /^\/([rj]\/[A-Za-z0-9_-]{43}(\?step=form)?|w\?why=signed_in&code=[A-Za-z0-9_-]{32})$/;

export async function signOut(form?: FormData): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(form?.get('next') === 'sign-in' ? '/login/sign-in' : '/login');
}
