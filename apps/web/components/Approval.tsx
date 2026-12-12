'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import type { Paise } from '@dwelldesk/core';
import { PrimaryButton, SecondaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

function useDone(state: State) {
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) toast(state.data ?? 'Saved');
  }, [state, toast]);
}

/** Opens the ID for 5 minutes. Every press is logged. */
export function ViewIdButton({
  docId,
  isPdf,
  view,
}: {
  docId: string;
  isPdf: boolean;
  view: (docId: string) => Promise<ActionResult<{ url: string }>>;
}) {
  const [pending, start] = useTransition();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <SecondaryButton
        className="w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await view(docId);
            if (r.ok) {
              setUrl(r.data.url);
              setError(null);
            } else setError(r.error.message);
          })
        }
      >
        {pending ? 'Opening…' : url ? 'Open again' : 'View ID'}
      </SecondaryButton>
      <p className="text-sm text-ink-muted">
        Opening an ID is recorded. The link to it stops working after 5 minutes.
      </p>
      {error && <p className="text-base text-danger">{error}</p>}
      {url &&
        (isPdf ? (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="block text-base font-semibold text-brand-700"
          >
            Open the PDF →
          </a>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable
          <img
            src={url}
            alt="ID document"
            className="w-full rounded-xl border border-line"
            referrerPolicy="no-referrer"
          />
        ))}
    </div>
  );
}

export function ApproveForm({
  tenancyId,
  rent,
  deposit,
  canApprove,
  action,
}: {
  tenancyId: string;
  rent: Paise | null;
  deposit: Paise | null;
  canApprove: boolean;
  action: Action;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state);
  const e = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="tenancyId" value={tenancyId} />
      <TextField
        name="rent"
        label="Monthly rent"
        inputMode="numeric"
        leading="₹"
        defaultValue={rent ? String(rent / 100) : ''}
        error={e?.rent}
      />
      <TextField
        name="deposit"
        label="Deposit"
        hint="Becomes a bill they can pay by UPI. Leave empty for none."
        inputMode="numeric"
        leading="₹"
        defaultValue={deposit ? String(deposit / 100) : ''}
        error={e?.deposit}
      />
      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending || !canApprove}>
        {pending ? 'Approving…' : 'Approve'}
      </PrimaryButton>
      {!canApprove && (
        <p className="text-base text-ink-muted">You can approve once their ID has arrived.</p>
      )}
    </ActionForm>
  );
}

export function AskAgainForm({ tenancyId, action }: { tenancyId: string; action: Action }) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state);
  const e = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <details className="rounded-card border border-line bg-surface p-4">
      <summary className="min-h-tap cursor-pointer text-base font-semibold">
        Ask for a new ID
      </summary>
      <ActionForm action={formAction} className="mt-3 space-y-3" noValidate>
        <input type="hidden" name="tenancyId" value={tenancyId} />
        <TextField
          name="reason"
          label="What is wrong?"
          placeholder="The photo is blurry"
          error={e?.reason}
        />
        <FormError message={state && !state.ok && !e ? state.error.message : null} />
        <SecondaryButton type="submit" className="w-full" disabled={pending}>
          Send back
        </SecondaryButton>
      </ActionForm>
    </details>
  );
}

export function CancelForm({ tenancyId, action }: { tenancyId: string; action: Action }) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state);
  return (
    <ActionForm action={formAction}>
      <input type="hidden" name="tenancyId" value={tenancyId} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-tap text-base font-semibold text-danger"
      >
        Cancel this booking
      </button>
      <FormError message={state && !state.ok ? state.error.message : null} />
    </ActionForm>
  );
}
