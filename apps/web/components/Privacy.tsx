'use client';

import { useActionState, useEffect } from 'react';
import { PrimaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { filesWord } from '@/lib/files-word';

type State = ActionResult<string | undefined> | null;

export function DeleteIdsForm({
  ids,
  screenshots,
  action,
}: {
  ids: number;
  screenshots: number;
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
        {pending ? 'Deleting…' : `Delete ${filesWord(ids, screenshots)}`}
      </PrimaryButton>
      <p className="text-sm text-ink-muted">
        This can&apos;t be undone. Each deletion is recorded.
      </p>
    </ActionForm>
  );
}
