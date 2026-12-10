'use client';

import { useActionState, useEffect, useState } from 'react';
import { formatPhone } from '@dwelldesk/core';
import { PrimaryButton } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { sendCode, verifyCode, type LoginState } from './actions';

const RESEND_SECONDS = 60;

export function LoginForm() {
  const [sendState, sendAction, sending] = useActionState<LoginState, FormData>(sendCode, null);
  const [verifyState, verifyAction, verifying] = useActionState<LoginState, FormData>(
    verifyCode,
    null,
  );
  const [editing, setEditing] = useState(false);
  const [wait, setWait] = useState(0);
  // Controlled so React does not clear the number after a failed attempt.
  const [phoneInput, setPhoneInput] = useState('');

  const phone = !editing && sendState?.ok ? sendState.data.phone : null;

  useEffect(() => {
    if (!phone) return;
    setWait(RESEND_SECONDS);
    const timer = setInterval(() => setWait((w) => (w > 0 ? w - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [phone, sendState]);

  if (!phone) {
    const error = sendState && !sendState.ok ? sendState.error.message : null;
    return (
      <ActionForm
        action={(f) => {
          setEditing(false);
          sendAction(f);
        }}
        className="space-y-4"
        noValidate
      >
        <label className="block">
          <span className="mb-1 block text-base font-semibold">Your mobile number</span>
          <span className="flex min-h-12 items-center rounded-xl border border-line bg-surface focus-within:border-brand-700">
            <span className="px-3 text-base text-ink-muted">+91</span>
            <input
              name="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="98765 43210"
              value={phoneInput}
              onChange={(ev) => setPhoneInput(ev.target.value)}
              required
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'phone-error' : undefined}
              className="min-h-12 w-full rounded-r-xl bg-transparent pr-3 text-lg outline-none"
            />
          </span>
        </label>
        {error && (
          <p id="phone-error" role="alert" className="text-base text-danger">
            {error}
          </p>
        )}
        <PrimaryButton type="submit" disabled={sending}>
          {sending ? 'Sending…' : 'Send code'}
        </PrimaryButton>
      </ActionForm>
    );
  }

  const error = verifyState && !verifyState.ok ? verifyState.error.message : null;
  return (
    <div className="space-y-4">
      <ActionForm action={verifyAction} className="space-y-4" noValidate>
        <input type="hidden" name="phone" value={phone} />
        <label className="block">
          <span className="mb-1 block text-base font-semibold">
            Enter the 6-digit code sent to {formatPhone(phone)}
          </span>
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            pattern="\d{6}"
            required
            autoFocus
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'code-error' : undefined}
            className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-center text-2xl tracking-[0.5em] outline-none focus:border-brand-700"
          />
        </label>
        {error && (
          <p id="code-error" role="alert" className="text-base text-danger">
            {error}
          </p>
        )}
        <PrimaryButton type="submit" disabled={verifying}>
          {verifying ? 'Checking…' : 'Sign in'}
        </PrimaryButton>
      </ActionForm>
      <div className="flex items-center justify-between text-base">
        <button
          type="button"
          className="min-h-tap font-semibold text-brand-700"
          onClick={() => setEditing(true)}
        >
          Change number
        </button>
        <ActionForm action={sendAction}>
          <input type="hidden" name="phone" value={phone} />
          <button
            type="submit"
            disabled={wait > 0 || sending}
            className="min-h-tap font-semibold text-brand-700 disabled:text-ink-muted"
          >
            {wait > 0 ? `Send again in ${wait}s` : 'Send again'}
          </button>
        </ActionForm>
      </div>
    </div>
  );
}
