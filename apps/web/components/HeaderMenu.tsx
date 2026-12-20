'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Sheet } from '@dwelldesk/ui';
import { signOut } from '@/app/login/actions';
import { switchProperty } from '@/app/shared-actions';

export interface PropertyOption {
  id: string;
  name: string;
  city: string;
}

/** Header menu: PG switcher (when there is more than one) and sign out. */
export function HeaderMenu({
  properties,
  currentPropertyId,
  links = [],
}: {
  properties: readonly PropertyOption[];
  currentPropertyId: string | null;
  /** Extra pages under Account, e.g. WhatsApp. */
  links?: readonly { href: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-tap min-w-tap items-center justify-center gap-2 rounded-md border border-line bg-surface px-3 text-base font-semibold text-ink hover:bg-surface-2"
        aria-haspopup="dialog"
        aria-label="Menu"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          className="h-5 w-5"
        >
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
        <span className="hidden min-[900px]:inline">
          {properties.length > 1 ? 'Account and switch PG' : 'Account'}
        </span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Account">
        {properties.length > 1 && (
          <div className="mb-4">
            <p className="mb-2 text-base font-semibold">Your PGs</p>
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
                      className={`flex min-h-12 w-full items-center justify-between rounded-md border p-3 text-left text-base ${
                        current ? 'border-ink bg-primary-tint font-semibold' : 'border-line'
                      }`}
                    >
                      <span>
                        {p.name} <span className="text-ink-muted">· {p.city}</span>
                      </span>
                      {current && <span className="text-sm text-ink">Showing</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {links.length > 0 && (
          <ul className="mb-4 space-y-2">
            {links.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  onClick={() => setOpen(false)}
                  className="flex min-h-12 w-full items-center rounded-md border border-line p-3 text-base font-semibold"
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <form action={signOut}>
          <button
            type="submit"
            className="min-h-12 w-full rounded-md border border-line-strong bg-surface text-base font-semibold text-danger"
          >
            Sign out
          </button>
        </form>
      </Sheet>
    </>
  );
}
