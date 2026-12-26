'use client';

import { useId } from 'react';

/** An on/off switch with its label. The change is saved at once. */
export function Toggle({
  label,
  hint,
  on,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={id}
      aria-describedby={`${id}-hint`}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-12 w-full items-center justify-between gap-4 text-left disabled:opacity-60"
    >
      <span>
        <span id={id} className="block text-base font-semibold">
          {label}
        </span>
        <span id={`${id}-hint`} className="block text-base text-ink-muted">
          {hint}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={`flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 ${on ? 'justify-end border-ink bg-ink' : 'justify-start border-line-strong bg-surface-2'}`}
      >
        <span className={`h-5 w-5 rounded-full ${on ? 'bg-white' : 'bg-ink-muted'}`} />
      </span>
    </button>
  );
}
