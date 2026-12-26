'use client';

import { useActionState, useEffect, useState } from 'react';
import { formatPhone } from '@dwelldesk/core';
import { PrimaryButton } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { PHONE_SIGN_IN_ENABLED } from '@/lib/auth-config';
import { sendCode, verifyCode, type CodeTarget, type LoginState } from './actions';

const RESEND_SECONDS = 60;
type Channel = CodeTarget['channel'];

function TargetFields({ target }: { target: CodeTarget }) {
  return (
    <>
      <input type="hidden" name="channel" value={target.channel} />
      {target.channel === 'phone' ? (
        <input type="hidden" name="phone" value={target.phone} />
      ) : (
        <input type="hidden" name="email" value={target.email} />
      )}
    </>
  );
}

/** intent 'owner' = creating an owner account; 'signin' = the account decides. */
export function LoginForm({
  intent,
  next,
}: {
  intent: 'signin' | 'owner';
  /** Where to go after the code: only a residents' link or a WhatsApp button's. */
  next?: string;
}) {
  const [sendState, sendAction, sending] = useActionState<LoginState, FormData>(sendCode, null);
  const [verifyState, verifyAction, verifying] = useActionState<LoginState, FormData>(
    verifyCode,
    null,
  );
  const [editing, setEditing] = useState(false);
  const [channel, setChannel] = useState<Channel>(PHONE_SIGN_IN_ENABLED ? 'phone' : 'email');
  const [wait, setWait] = useState(0);
  // Controlled so React does not clear what was typed after a failed attempt.
  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');

  const target = !editing && sendState?.ok ? sendState.data : null;

  useEffect(() => {
    if (!target) return;
    setWait(RESEND_SECONDS);
    const timer = setInterval(() => setWait((w) => (w > 0 ? w - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [target, sendState]);

  if (!target) {
    const error = sendState && !sendState.ok ? sendState.error.message : null;
    const errorProps = {
      'aria-invalid': error ? true : undefined,
      'aria-describedby': error ? 'send-error' : undefined,
    } as const;
    return (
      <div key="send" className="space-y-4">
        <ActionForm
          action={(f) => {
            setEditing(false);
            sendAction(f);
          }}
          className="space-y-4"
          noValidate
        >
          <input type="hidden" name="channel" value={channel} />
          {channel === 'phone' ? (
            <label className="block">
              <span className="mb-1 block text-base font-semibold">Mobile number</span>
              <span className="flex min-h-12 items-center rounded-md border border-line-strong bg-surface focus-within:border-ink">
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
                  {...errorProps}
                  className="min-h-12 w-full rounded-r-xl bg-transparent pr-3 text-lg outline-none"
                />
              </span>
            </label>
          ) : (
            <label className="block">
              <span className="mb-1 block text-base font-semibold">Email</span>
              <input
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                placeholder="name@example.com"
                value={emailInput}
                onChange={(ev) => setEmailInput(ev.target.value)}
                required
                {...errorProps}
                className="min-h-12 w-full rounded-md border border-line-strong bg-surface px-3 text-lg outline-none focus:border-ink"
              />
            </label>
          )}
          {error && (
            <p id="send-error" role="alert" className="text-base text-danger">
              {error}
            </p>
          )}
          <PrimaryButton type="submit" disabled={sending}>
            {sending ? 'Sending…' : 'Send code'}
          </PrimaryButton>
        </ActionForm>
        {PHONE_SIGN_IN_ENABLED && (
          <button
            type="button"
            className="min-h-tap text-base font-semibold text-primary"
            onClick={() => setChannel(channel === 'phone' ? 'email' : 'phone')}
          >
            {channel === 'phone' ? 'Use email instead' : 'Use mobile number instead'}
          </button>
        )}
      </div>
    );
  }

  const error = verifyState && !verifyState.ok ? verifyState.error.message : null;
  const sentTo = target.channel === 'phone' ? formatPhone(target.phone) : target.email;
  return (
    <div key="verify" className="space-y-4">
      <ActionForm action={verifyAction} className="space-y-4" noValidate>
        <TargetFields target={target} />
        <input type="hidden" name="intent" value={intent} />
        {next && <input type="hidden" name="next" value={next} />}
        <label className="block">
          <span className="mb-1 block text-base font-semibold break-words">
            Enter the 6-digit code sent to {sentTo}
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
            className="min-h-12 w-full rounded-md border border-line-strong bg-surface px-3 text-center text-2xl tracking-[0.5em] outline-none focus:border-ink"
          />
        </label>
        {target.channel === 'email' && (
          <p className="text-sm text-ink-muted">Not there? Check your spam folder.</p>
        )}
        {error && (
          <p id="code-error" role="alert" className="text-base text-danger">
            {error}
          </p>
        )}
        <PrimaryButton type="submit" disabled={verifying}>
          {verifying ? 'Checking…' : intent === 'owner' ? 'Continue' : 'Sign in'}
        </PrimaryButton>
      </ActionForm>
      <div className="flex items-center justify-between text-base">
        <button
          type="button"
          className="min-h-tap font-semibold text-primary"
          onClick={() => setEditing(true)}
        >
          {target.channel === 'phone' ? 'Change number' : 'Change email'}
        </button>
        <ActionForm action={sendAction}>
          <TargetFields target={target} />
          <button
            type="submit"
            disabled={wait > 0 || sending}
            className="min-h-tap font-semibold text-primary disabled:text-ink-muted"
          >
            {wait > 0 ? `Send again in ${wait}s` : 'Send again'}
          </button>
        </ActionForm>
      </div>
    </div>
  );
}
