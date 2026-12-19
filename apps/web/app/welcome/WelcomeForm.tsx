'use client';

import { useActionState } from 'react';
import { PrimaryButton } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { createOwnerAccount } from './actions';

/** "Almost there": the owner's name, their PG, and where it is. */
export function OwnerDetailsForm() {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(
    createOwnerAccount,
    null,
  );
  const errors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <ActionForm action={action} className="space-y-4" noValidate>
      <TextField
        name="fullName"
        label="Your name"
        autoComplete="name"
        error={errors?.fullName}
        required
      />
      <TextField
        name="pgName"
        label="PG or hostel name"
        placeholder="e.g. Sunrise Residency"
        autoComplete="organization"
        error={errors?.pgName}
        required
      />
      <TextField
        name="place"
        label="Area and city"
        placeholder="e.g. Wakad, Pune"
        error={errors?.place}
        required
      />
      {state && !state.ok && !errors && (
        <p role="alert" className="text-base text-danger">
          {state.error.message}
        </p>
      )}
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Setting up…' : 'Set up my PG'}
      </PrimaryButton>
      <p className="text-sm text-ink-muted">
        Got more than one PG? Add the others after this one. They all stay under one login.
      </p>
    </ActionForm>
  );
}
