'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  formatDate,
  formatINR,
  noticeCheck,
  parseRupeesInput,
  settle,
  shortNoticeCharge,
  type LocalDate,
  type Paise,
} from '@dwelldesk/core';
import { Card, PrimaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import type { MoveOutView } from '@/lib/move-out';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

const rupeesText = (p: Paise) => String(p / 100);

function useDone(state: State) {
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) toast(state.data ?? 'Saved');
  }, [state, toast]);
}

/** Notice and lock-in check, in words. Advice only. */
export function NoticeAdvice({
  v,
  leavingOn,
  givenOn,
}: {
  v: MoveOutView;
  leavingOn: LocalDate;
  givenOn: LocalDate;
}) {
  const c = noticeCheck({
    joinDate: v.joinDate,
    noticeDays: v.noticeDays,
    lockInMonths: v.lockInMonths,
    givenOn,
    leavingOn,
  });
  return (
    <ul className="space-y-1 text-base">
      <li>
        Notice given {formatDate(givenOn)}: {c.daysGiven} days.{' '}
        {c.shortBy > 0 ? (
          <span className="font-semibold text-danger">
            {c.shortBy} days short of {v.noticeDays}.
          </span>
        ) : (
          <span className="font-semibold text-status-occupied">Enough notice.</span>
        )}
      </li>
      {c.lockInLastDay && (
        <li>
          {c.inLockIn ? (
            <span className="font-semibold text-danger">
              Leaving inside the lock-in (until {formatDate(c.lockInLastDay, true)}).
            </span>
          ) : (
            <>Lock-in done ({formatDate(c.lockInLastDay, true)}).</>
          )}
        </li>
      )}
    </ul>
  );
}

export function NoticeRequest({
  v,
  confirm,
  dismiss,
}: {
  v: MoveOutView;
  confirm: Action;
  dismiss: Action;
}) {
  const [cState, confirmAction, cPending] = useActionState<State, FormData>(confirm, null);
  const [dState, dismissAction, dPending] = useActionState<State, FormData>(dismiss, null);
  useDone(cState);
  useDone(dState);
  if (!v.requestOn) return null;
  return (
    <Card className="space-y-3">
      <p className="text-lg font-bold">
        {v.name} wants to leave on {formatDate(v.requestOn, true)}
      </p>
      <NoticeAdvice v={v} leavingOn={v.requestOn} givenOn={v.requestedOn ?? v.requestOn} />
      <ActionForm action={confirmAction}>
        <input type="hidden" name="tenancyId" value={v.tenancyId} />
        <input type="hidden" name="date" value={v.requestOn} />
        <PrimaryButton type="submit" disabled={cPending}>
          {cPending ? 'Saving…' : 'Confirm leaving date'}
        </PrimaryButton>
      </ActionForm>
      <ActionForm action={dismissAction}>
        <input type="hidden" name="tenancyId" value={v.tenancyId} />
        <button
          type="submit"
          disabled={dPending}
          className="min-h-tap text-base font-semibold text-danger"
        >
          Dismiss
        </button>
      </ActionForm>
      <FormError
        message={
          [cState, dState].map((s) => (s && !s.ok ? s.error.message : null)).find(Boolean) ?? null
        }
      />
    </Card>
  );
}

interface Row {
  key: number;
  reason: string;
  amount: string;
}

export function SettleForm({
  v,
  today,
  action,
}: {
  v: MoveOutView;
  today: LocalDate;
  action: Action;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state);
  const leavingOn = v.leavingOn!;
  const short = noticeCheck({
    joinDate: v.joinDate,
    noticeDays: v.noticeDays,
    lockInMonths: v.lockInMonths,
    givenOn: v.noticeGivenOn ?? leavingOn,
    leavingOn,
  }).shortBy;
  const [rows, setRows] = useState<Row[]>(() => {
    const charge = shortNoticeCharge(v.monthlyRent, short);
    return charge > 0
      ? [{ key: 0, reason: `Short notice (${short} days)`, amount: rupeesText(charge) }]
      : [{ key: 0, reason: '', amount: '' }];
  });
  const [method, setMethod] = useState('');

  const preview = useMemo(() => {
    const deductions = rows
      .filter((r) => r.reason.trim() !== '' || r.amount.trim() !== '')
      .map((r) => parseRupeesInput(r.amount) ?? (0 as Paise));
    return settle({ held: v.held, dues: v.dues, deductions });
  }, [rows, v.held, v.dues]);

  const blocked =
    leavingOn > today
      ? `You can settle from ${formatDate(leavingOn, true)}, their last day.`
      : v.billsToCreate > 0
        ? 'Create their last bills on the Rent tab first.'
        : v.waitingPayments > 0
          ? `Check ${v.waitingPayments === 1 ? 'their waiting payment' : `their ${v.waitingPayments} waiting payments`} on the Rent tab first.`
          : null;

  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="tenancyId" value={v.tenancyId} />
      <Card className="space-y-1">
        <Line label="Deposit held" value={v.held} />
        <Line label="Unpaid bills" value={v.dues} />
      </Card>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-lg font-bold text-brand-900">Deductions</legend>
        {rows.map((r, i) => (
          <div key={r.key} className="grid grid-cols-[1fr_7rem] gap-2">
            <input
              name="reason"
              aria-label={`Deduction ${i + 1} reason`}
              value={r.reason}
              placeholder="Cleaning, damage…"
              onChange={(e) =>
                setRows(rows.map((x) => (x.key === r.key ? { ...x, reason: e.target.value } : x)))
              }
              className="min-h-12 w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-lg"
            />
            <input
              name="amount"
              aria-label={`Deduction ${i + 1} amount in rupees`}
              inputMode="numeric"
              value={r.amount}
              placeholder="₹"
              onChange={(e) =>
                setRows(rows.map((x) => (x.key === r.key ? { ...x, amount: e.target.value } : x)))
              }
              className="num min-h-12 w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-lg"
            />
          </div>
        ))}
        {rows.length < 10 && (
          <button
            type="button"
            onClick={() => setRows([...rows, { key: Date.now(), reason: '', amount: '' }])}
            className="min-h-tap text-base font-semibold text-brand-700"
          >
            + Add a deduction
          </button>
        )}
      </fieldset>

      <Card className="space-y-1">
        <Line label="From deposit" value={preview.fromDeposit} />
        {preview.stillOwed > 0 && <Line label="Still owes you" value={preview.stillOwed} strong />}
        <Line label="Give back" value={preview.refund} strong />
      </Card>

      {preview.refund > 0 && (
        <fieldset>
          <legend className="mb-1 text-base font-semibold">How are you giving it back?</legend>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['upi', 'UPI'],
              ['cash', 'Cash'],
              ['bank', 'Bank'],
            ].map(([value, label]) => (
              <label
                key={value}
                className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-line text-base font-semibold has-checked:border-brand-700 has-checked:bg-brand-100"
              >
                <input
                  type="radio"
                  name="refundMethod"
                  value={value}
                  checked={method === value}
                  onChange={() => setMethod(value!)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
          {method !== '' && method !== 'cash' && (
            <label className="mt-2 block">
              <span className="mb-1 block text-base font-semibold">
                Reference number (optional)
              </span>
              <input
                name="refundRef"
                maxLength={40}
                className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
              />
            </label>
          )}
        </fieldset>
      )}

      {blocked ? (
        <Card className="border-status-notice">
          <p className="text-base font-semibold">{blocked}</p>
          {leavingOn <= today && (
            <Link href="/owner/rent" className="mt-1 block text-base font-semibold text-brand-700">
              Go to Rent →
            </Link>
          )}
        </Card>
      ) : (
        <>
          <FormError message={state && !state.ok ? state.error.message : null} />
          <PrimaryButton type="submit" disabled={pending || (preview.refund > 0 && method === '')}>
            {pending
              ? 'Settling…'
              : preview.refund > 0
                ? `Settle · give back ${formatINR(preview.refund)}`
                : 'Settle'}
          </PrimaryButton>
          <p className="text-sm text-ink-muted">
            This can&apos;t be undone. The leaving date is locked after this.
          </p>
        </>
      )}
    </ActionForm>
  );
}

function Line({ label, value, strong }: { label: string; value: Paise; strong?: boolean }) {
  return (
    <p className={`flex justify-between text-base ${strong ? 'font-bold' : ''}`}>
      <span>{label}</span>
      <span className="num">{formatINR(value)}</span>
    </p>
  );
}

export function SettlementSummary({ s }: { s: NonNullable<MoveOutView['settlement']> }) {
  const how =
    { upi: 'by UPI', cash: 'in cash', bank: 'by bank transfer', none: '' }[s.refundMethod] ?? '';
  return (
    <Card className="space-y-1">
      <p className="text-lg font-bold">Settled on {formatDate(s.settledOn, true)}</p>
      <Line label="Deposit held" value={s.held} />
      <Line label="Unpaid bills" value={s.dues} />
      <Line label="Deductions" value={s.deductions} />
      <Line label="From deposit" value={s.fromDeposit} />
      {s.stillOwed > 0 && <Line label="Still owes you" value={s.stillOwed} strong />}
      <Line label={`Given back ${how}`.trim()} value={s.refund} strong />
      {s.refundRef && <p className="text-sm text-ink-muted">Reference {s.refundRef}</p>}
    </Card>
  );
}
