'use client';

import { useActionState, useEffect, useState } from 'react';
import {
  addDays,
  formatDate,
  formatINR,
  localDate,
  type LocalDate,
  type Paise,
} from '@dwelldesk/core';
import { Card, PrimaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import type { TenantMoveOut } from '@/lib/move-out';
import { NOTICE_CODE_SENT } from '@/lib/notice';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

const inr = (n: number) => formatINR(n as Paise);

/** Tenant page: give notice, and after moving out, how the deposit was used. */
export function TenantLeaving({
  token,
  today,
  m,
  give,
  withdraw,
  stepUp = false,
}: {
  token: string;
  today: LocalDate;
  m: TenantMoveOut;
  give: Action;
  withdraw: Action;
  /** Signed in: the notice needs a code sent to their email first. */
  stepUp?: boolean;
}) {
  const [gState, giveAction, gPending] = useActionState<State, FormData>(give, null);
  const [wState, withdrawAction, wPending] = useActionState<State, FormData>(withdraw, null);
  const toast = useToast();
  const codeSent = gState?.ok && gState.data === NOTICE_CODE_SENT;
  const [awaitingCode, setAwaitingCode] = useState(false);
  const [date, setDate] = useState<string>(addDays(today, m.notice_days ?? 30));
  useEffect(() => {
    if (!gState) return;
    if (gState.ok && gState.data === NOTICE_CODE_SENT) {
      setAwaitingCode(true);
      toast('We sent a 6-digit code to your email');
    } else if (gState.ok) {
      setAwaitingCode(false);
      toast(gState.data ?? 'Sent');
    }
  }, [gState, toast]);
  const askCode =
    stepUp &&
    (awaitingCode || codeSent || Boolean(gState && !gState.ok && gState.fieldErrors?.code));
  useEffect(() => {
    if (wState?.ok) toast(wState.data ?? 'Done');
  }, [wState, toast]);

  const s = m.settlement;
  let body: React.ReactNode;
  if (s) {
    const how =
      { upi: ' by UPI', cash: ' in cash', bank: ' by bank transfer' }[s.refund_method] ?? '';
    body = (
      <Card className="space-y-1">
        <p className="text-base font-semibold">Your deposit</p>
        <Row label="Deposit" value={inr(s.held)} />
        {s.dues > 0 && <Row label="Unpaid rent" value={`− ${inr(s.dues)}`} />}
        {s.items.map((i, n) => (
          <Row key={n} label={i.description} value={`− ${inr(i.amount)}`} />
        ))}
        <Row label={`Given back${how}`} value={inr(s.refund)} strong />
        {s.still_owed > 0 && <Row label="You still owe" value={inr(s.still_owed)} strong />}
      </Card>
    );
  } else if (m.move_out_date) {
    body = (
      <Card>
        <p className="text-base">
          Your last day is{' '}
          <span className="font-semibold">{formatDate(localDate(m.move_out_date), true)}</span>.
          {m.deposit_held > 0 &&
            ` Your deposit of ${inr(m.deposit_held)} will be settled after you leave.`}
        </p>
      </Card>
    );
  } else if (m.request_on) {
    body = (
      <Card className="space-y-2">
        <p className="text-base">
          You asked to leave on{' '}
          <span className="font-semibold">{formatDate(localDate(m.request_on), true)}</span>.
          Waiting for your PG to confirm.
        </p>
        <ActionForm action={withdrawAction}>
          <input type="hidden" name="token" value={token} />
          <button
            type="submit"
            disabled={wPending}
            className="min-h-tap text-base font-semibold text-danger"
          >
            I&apos;m not leaving
          </button>
        </ActionForm>
        <FormError message={wState && !wState.ok ? wState.error.message : null} />
      </Card>
    );
  } else {
    const notice = m.notice_days ?? 30;
    body = (
      <details className="rounded-card border border-line bg-surface p-4">
        <summary className="min-h-tap cursor-pointer text-base font-semibold">Give notice</summary>
        <ActionForm action={giveAction} className="mt-3 space-y-3" noValidate>
          <input type="hidden" name="token" value={token} />
          <p className="text-base text-ink-muted">Your PG asks for {notice} days&apos; notice.</p>
          <TextField
            name="date"
            label="Your last day"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            error={gState && !gState.ok ? gState.fieldErrors?.date : undefined}
          />
          {stepUp && !askCode && (
            <p className="text-sm text-ink-muted">
              To be sure it’s you, we’ll email you a code to confirm.
            </p>
          )}
          {askCode && (
            <TextField
              name="code"
              label="Code from your email"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              error={gState && !gState.ok ? gState.fieldErrors?.code : undefined}
            />
          )}
          <FormError
            message={gState && !gState.ok && !gState.fieldErrors ? gState.error.message : null}
          />
          <PrimaryButton type="submit" disabled={gPending}>
            {gPending ? 'Sending…' : askCode ? 'Confirm notice' : 'Send notice'}
          </PrimaryButton>
        </ActionForm>
      </details>
    );
  }

  return (
    <section aria-labelledby="leaving-h" className="space-y-2">
      <h2 id="leaving-h" className="text-lg font-bold text-ink">
        Leaving
      </h2>
      {body}
    </section>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className={`flex justify-between gap-2 text-base ${strong ? 'font-bold' : ''}`}>
      <span>{label}</span>
      <span className="num">{value}</span>
    </p>
  );
}
