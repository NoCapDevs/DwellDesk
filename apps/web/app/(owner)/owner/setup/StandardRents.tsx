'use client';

import { useActionState, useEffect } from 'react';
import { sharingLabel } from '@dwelldesk/core';
import { Card, SecondaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { saveStandardRents } from './actions';

/** Standard rent per bed for each room size in the PG (rupees). */
export function StandardRents({ rents }: { rents: { beds: number; rupees: number | null }[] }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(
    saveStandardRents,
    null,
  );
  const toast = useToast();
  const e = state && !state.ok ? state.fieldErrors : undefined;
  useEffect(() => {
    if (state?.ok) toast('Rents saved');
  }, [state, toast]);

  if (rents.length === 0) return null;
  return (
    <ActionForm action={action} noValidate>
      <Card className="space-y-3">
        <div>
          <h2 className="text-lg font-bold">Standard rent per bed</h2>
          <p className="text-sm text-ink-muted">
            Joining links start from these. A warden who changes it needs your OK.
          </p>
        </div>
        {rents.map(({ beds, rupees }) => (
          <div key={beds}>
            <label className="flex items-center justify-between gap-3">
              <span className="text-base">
                <b>{sharingLabel(beds)}</b> room
              </span>
              <span className="flex items-center gap-1.5">
                <span className="text-ink-muted">₹</span>
                <input
                  name={`rent-${beds}`}
                  inputMode="numeric"
                  aria-label={`Rent per bed, ${sharingLabel(beds)} room`}
                  defaultValue={rupees ?? ''}
                  className={`min-h-12 w-32 rounded-md border bg-surface px-3 text-right font-display text-lg ${e?.[`rent-${beds}`] ? 'border-danger' : 'border-line-strong'}`}
                />
              </span>
            </label>
            {e?.[`rent-${beds}`] && (
              <p role="alert" className="mt-1 text-right text-sm text-danger">
                {e[`rent-${beds}`]}
              </p>
            )}
          </div>
        ))}
        <FormError message={state && !state.ok && !e ? state.error.message : null} />
        <SecondaryButton type="submit" disabled={pending} className="w-full">
          {pending ? 'Saving…' : 'Save rents'}
        </SecondaryButton>
      </Card>
    </ActionForm>
  );
}
