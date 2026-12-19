'use client';

import { useActionState, useState } from 'react';
import { Card, PrimaryButton } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { VISIT_TIMES, sharing } from '@/lib/enquiries';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

const pill =
  'flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong bg-surface px-4 text-base font-semibold has-checked:border-ink has-checked:bg-ink has-checked:text-white';

function Pills({
  name,
  legend,
  options,
  error,
}: {
  name: string;
  legend: string;
  options: readonly (readonly [string, string])[];
  error?: string | undefined;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-base font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([value, label]) => (
          <label key={value} className={pill}>
            <input type="radio" name={name} value={value} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-base text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Desk QR: I'm interested (roadmap 1.9). Under a minute, no account. */
export function EnquiryForm({
  token,
  pgName,
  roomTypes,
  months,
  optInWording,
  action,
}: {
  token: string;
  pgName: string;
  roomTypes: number[];
  /** [YYYY-MM-01, "Dec 2026"] */
  months: [string, string][];
  optInWording: string;
  action: Action;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const e = state && !state.ok ? state.fieldErrors : undefined;

  if (state?.ok) {
    return (
      <div role="status">
        <Card className="space-y-2">
          <p className="text-xl font-bold">Thanks, {state.data}!</p>
          <p className="text-base">
            {pgName} will call you to fix a time to visit. Save their number when they call.
          </p>
        </Card>
      </div>
    );
  }
  if (!open) {
    return (
      <PrimaryButton type="button" onClick={() => setOpen(true)}>
        I’m interested
      </PrimaryButton>
    );
  }
  return (
    <Card>
      <ActionForm action={formAction} className="space-y-4" noValidate>
        <input type="hidden" name="token" value={token} />
        <h2 className="text-xl font-bold">I’m interested</h2>
        <TextField name="name" label="Your name" autoComplete="name" error={e?.name} />
        <TextField
          name="phone"
          label="Mobile number"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          error={e?.phone}
        />
        <Pills
          name="beds"
          legend="Room type"
          options={[...roomTypes.map((b) => [String(b), sharing(b)] as const), ['any', 'Any']]}
          error={e?.beds}
        />
        <Pills name="month" legend="Moving in" options={months} error={e?.month} />
        <Pills name="visit" legend="Best time to visit" options={VISIT_TIMES} error={e?.visit} />
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface p-3">
          <input type="checkbox" name="optIn" className="mt-1 h-5 w-5 shrink-0 accent-primary" />
          <span className="text-base">{optInWording}</span>
        </label>
        <FormError message={state && !state.ok && !e ? state.error.message : null} />
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? 'Sending…' : 'Send'}
        </PrimaryButton>
      </ActionForm>
    </Card>
  );
}
