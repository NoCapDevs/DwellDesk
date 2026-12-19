'use client';

import { useActionState, useEffect, useState } from 'react';
import type { LocalDate } from '@dwelldesk/core';
import { PrimaryButton, SecondaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

const input =
  'min-h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-base aria-invalid:border-danger';

/**
 * Cash handover report (roadmap 1.13): several residents' cash at once. No total is shown:
 * wardens never see money totals (domain rule 2).
 */
export function HandoverForm(props: {
  tenants: { tenancyId: string; label: string }[];
  today: LocalDate;
  action: Action;
}) {
  const [round, setRound] = useState(0);
  return <Rows key={round} {...props} onDone={() => setRound((n) => n + 1)} />;
}

function Rows({
  tenants,
  today,
  action,
  onDone,
}: {
  tenants: { tenancyId: string; label: string }[];
  today: LocalDate;
  action: Action;
  onDone: () => void;
}) {
  const [rows, setRows] = useState<number[]>([0, 1, 2]);
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const toast = useToast();
  const e = state && !state.ok ? state.fieldErrors : undefined;
  useEffect(() => {
    if (state?.ok) {
      toast(state.data ?? 'Sent');
      onDone();
    }
  }, [state, toast, onDone]);

  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <p className="text-base text-ink-muted">
        One row per resident. Leave a row empty if you don’t need it.
      </p>
      <ol className="space-y-3">
        {rows.map((key, i) => (
          <li key={key} className="space-y-2 rounded-xl border border-line p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
                Payment {i + 1}
              </span>
              {rows.length > 1 && (
                <button
                  type="button"
                  onClick={() => setRows((r) => r.filter((k) => k !== key))}
                  className="min-h-tap text-base font-semibold text-ink-muted"
                  aria-label={`Remove payment ${i + 1}`}
                >
                  Remove
                </button>
              )}
            </div>
            <div className="block space-y-1">
              <span aria-hidden className="text-base font-semibold">
                Resident
              </span>
              <select
                name="tenancyId"
                defaultValue=""
                aria-label={`Payment ${i + 1} resident`}
                aria-invalid={Boolean(e?.[`tenancyId.${i}`])}
                className={input}
              >
                <option value="">Pick a resident</option>
                {tenants.map((t) => (
                  <option key={t.tenancyId} value={t.tenancyId}>
                    {t.label}
                  </option>
                ))}
              </select>
              {e?.[`tenancyId.${i}`] && (
                <span role="alert" className="block text-base text-danger">
                  {e[`tenancyId.${i}`]}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="block space-y-1">
                <span aria-hidden className="text-base font-semibold">
                  Amount (₹)
                </span>
                <input
                  name="amount"
                  inputMode="numeric"
                  aria-label={`Payment ${i + 1} amount in rupees`}
                  aria-invalid={Boolean(e?.[`amount.${i}`])}
                  className={input}
                />
                {e?.[`amount.${i}`] && (
                  <span role="alert" className="block text-base text-danger">
                    {e[`amount.${i}`]}
                  </span>
                )}
              </div>
              <div className="block space-y-1">
                <span aria-hidden className="text-base font-semibold">
                  Received on
                </span>
                <input
                  name="paidOn"
                  type="date"
                  max={today}
                  defaultValue={today}
                  aria-label={`Payment ${i + 1} received on`}
                  className={input}
                />
              </div>
            </div>
          </li>
        ))}
      </ol>
      {rows.length < 40 && (
        <SecondaryButton
          type="button"
          onClick={() => setRows((r) => [...r, Math.max(-1, ...r) + 1])}
        >
          Add a row
        </SecondaryButton>
      )}
      <TextField
        name="handedOn"
        label="Handed over on"
        type="date"
        max={today}
        defaultValue={today}
        error={e?.handedOn}
      />
      <TextField name="note" label="Note" hint="Optional" maxLength={200} />
      <FormError message={state && !state.ok ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Hand over to owner'}
      </PrimaryButton>
    </ActionForm>
  );
}
