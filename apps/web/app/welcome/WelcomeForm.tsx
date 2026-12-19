'use client';

import { useActionState } from 'react';
import { PrimaryButton } from '@dwelldesk/ui';
import { TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { ActionForm } from '@/components/ActionForm';
import { createOrganization } from './actions';

export function WelcomeForm() {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(
    createOrganization,
    null,
  );
  const errors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <ActionForm action={action} className="space-y-4" noValidate>
      <TextField
        name="name"
        label="What's your PG called?"
        hint="Residents see this name on their rent page."
        placeholder="Sunrise PG"
        autoComplete="organization"
        error={errors?.name}
        required
      />
      {state && !state.ok && !errors && (
        <p role="alert" className="text-base text-danger">
          {state.error.message}
        </p>
      )}
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Continue'}
      </PrimaryButton>
    </ActionForm>
  );
}
