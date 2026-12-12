'use client';

import { useActionState } from 'react';
import type { LocalDate, Paise } from '@dwelldesk/core';
import { PrimaryButton } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';

type State = ActionResult<string | undefined> | null;

export function TenantPayForm({
  token,
  due,
  today,
  action,
}: {
  token: string;
  due: Paise;
  today: LocalDate;
  action: (prev: State, form: FormData) => Promise<State>;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  if (state?.ok) return <p className="text-base font-semibold text-brand-900">{state.data}</p>;
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <TextField
        name="amount"
        label="Amount you paid"
        inputMode="decimal"
        leading="₹"
        defaultValue={String(due / 100)}
        error={fe?.amount}
      />
      <TextField
        name="upiRef"
        label="UPI reference number"
        hint="12 digits, in your UPI app's payment details"
        inputMode="numeric"
        autoComplete="off"
        error={fe?.upiRef}
      />
      <TextField
        name="paidOn"
        label="Paid on"
        type="date"
        defaultValue={today}
        max={today}
        error={fe?.paidOn}
      />
      <FormError message={state && !state.ok && !fe ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Send to my PG'}
      </PrimaryButton>
    </ActionForm>
  );
}
