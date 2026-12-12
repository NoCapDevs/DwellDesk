'use client';

import { useActionState, useEffect } from 'react';
import { PrimaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';

type State = ActionResult<string | undefined> | null;

export function DeleteIdsForm({
  count,
  action,
}: {
  count: number;
  action: (prev: State, form: FormData) => Promise<State>;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) toast(state.data ?? 'Done');
  }, [state, toast]);
  return (
    <ActionForm action={formAction} className="space-y-2">
      <FormError message={state && !state.ok ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Deleting…' : count === 1 ? 'Delete 1 ID photo' : `Delete ${count} ID photos`}
      </PrimaryButton>
      <p className="text-sm text-ink-muted">
        This can&apos;t be undone. Each deletion is recorded.
      </p>
    </ActionForm>
  );
}
