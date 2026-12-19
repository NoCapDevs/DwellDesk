import type { ReactNode } from 'react';
import { Wordmark } from '@dwelldesk/ui';
import { signOut } from '@/app/login/actions';
import { cancelSetup } from './actions';

/** Setup has no app navigation until the PG is live (V4 prototype "setupShell"). */
export function SetupShell({
  label,
  canCancel,
  children,
}: {
  label: string;
  canCancel: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-ground/95 px-4 py-3 backdrop-blur">
        <Wordmark size={26} />
        <span className="ml-1.5 min-w-0 flex-1 truncate text-sm text-ink-muted">{label}</span>
        <form action={canCancel ? cancelSetup : signOut}>
          <button type="submit" className="min-h-tap px-2 text-base font-semibold text-ink-muted">
            {canCancel ? 'Cancel' : 'Exit'}
          </button>
        </form>
      </header>
      <main className="mx-auto w-full max-w-[640px] px-5 pt-6 pb-12">{children}</main>
    </div>
  );
}

export function StepHeader({
  pgName,
  step,
  steps,
  title,
}: {
  pgName: string;
  step: number;
  steps: readonly string[];
  title: string;
}) {
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
          {pgName ? `${pgName} · ` : ''}step {step} of {steps.length} · {steps[step - 1]}
        </p>
        <h1 className="text-[1.75rem] font-bold leading-tight text-ink">{title}</h1>
      </div>
      <div className="flex gap-1.5" aria-hidden>
        {steps.map((s, i) => (
          <span
            key={s}
            className={`h-1.5 flex-1 rounded-full ${i < step ? 'bg-primary' : 'bg-line'}`}
          />
        ))}
      </div>
    </div>
  );
}
