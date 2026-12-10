'use client';

import { useState, useTransition } from 'react';
import { Sheet } from '@dwelldesk/ui';
import { signOut } from '@/app/login/actions';
import { switchProperty } from '@/app/shared-actions';

export interface PropertyOption {
  id: string;
  name: string;
  city: string;
}

/** Header menu: building switcher (when there is more than one) and sign out. */
export function HeaderMenu({
  properties,
  currentPropertyId,
}: {
  properties: readonly PropertyOption[];
  currentPropertyId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-tap rounded-lg px-3 text-base font-semibold text-white/90 active:bg-white/10"
        aria-haspopup="dialog"
      >
        Menu
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Menu">
        {properties.length > 1 && (
          <div className="mb-4">
            <p className="mb-2 text-base font-semibold">Building</p>
            <ul className="space-y-2">
              {properties.map((p) => {
                const current = p.id === currentPropertyId;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      disabled={pending}
                      aria-current={current ? 'true' : undefined}
                      onClick={() =>
                        startTransition(async () => {
                          await switchProperty(p.id);
                          setOpen(false);
                        })
                      }
                      className={`flex min-h-12 w-full items-center justify-between rounded-xl border p-3 text-left text-base ${
                        current ? 'border-brand-700 bg-brand-100 font-semibold' : 'border-line'
                      }`}
                    >
                      <span>
                        {p.name} <span className="text-ink-muted">· {p.city}</span>
                      </span>
                      {current && <span className="text-sm text-brand-900">Showing</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <form action={signOut}>
          <button
            type="submit"
            className="min-h-12 w-full rounded-xl border border-line text-base font-semibold text-danger"
          >
            Sign out
          </button>
        </form>
      </Sheet>
    </>
  );
}
