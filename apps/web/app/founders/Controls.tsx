'use client';

import { useState, useTransition } from 'react';
import { PrimaryButton, SecondaryButton, Sheet, useToast } from '@dwelldesk/ui';
import { Toggle } from '@/components/Toggle';
import { setSwitch, tryAgain, type SwitchChange } from './actions';

export function TryAgain({ id, label }: { id: string; label: string }) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  return (
    <SecondaryButton
      disabled={pending}
      aria-label={`Try again: ${label}`}
      onClick={() =>
        startTransition(async () => {
          const r = await tryAgain(id);
          if (r.ok) toast(r.data);
          else toast(r.error.message, 'bad');
        })
      }
    >
      {pending ? 'Trying…' : 'Try again'}
    </SecondaryButton>
  );
}

/** A switch that asks first. */
export function ConfirmSwitch({
  pg,
  part,
  on,
  label,
  hint,
  where,
}: Omit<SwitchChange, 'on'> & { on: boolean; label: string; hint: string; where: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const verb = on ? 'Turn off' : 'Turn on';
  const close = () => {
    setOpen(false);
    setError('');
  };
  return (
    <>
      <Toggle label={label} hint={hint} on={on} disabled={pending} onChange={() => setOpen(true)} />
      <Sheet open={open} onClose={close} title={`${verb}: ${label.toLowerCase()}?`}>
        <div className="space-y-3">
          <p className="text-base">For {where}. It counts from the next message.</p>
          {error && (
            <p role="alert" className="text-base font-semibold text-danger">
              {error}
            </p>
          )}
          <PrimaryButton
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const r = await setSwitch({ pg, part, on: !on });
                if (r.ok) close();
                else setError(r.error.message);
              })
            }
          >
            {verb}
          </PrimaryButton>
          <SecondaryButton className="w-full" disabled={pending} onClick={close}>
            Cancel
          </SecondaryButton>
        </div>
      </Sheet>
    </>
  );
}
