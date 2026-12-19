import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from '@dwelldesk/ui';

/** Sign-in and sign-up screens (V4 prototype "authLayout"): one calm column. */
export function AuthLayout({
  eyebrow,
  title,
  sub,
  back,
  children,
}: {
  eyebrow: string;
  title: string;
  sub?: ReactNode;
  back?: { href: string; label?: string };
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-8 px-5 py-8">
      <Wordmark size={34} />
      <div className="space-y-6">
        {back && (
          <Link
            href={back.href}
            className="inline-flex min-h-tap items-center gap-1 text-base font-semibold text-ink-muted"
          >
            <span aria-hidden>←</span> {back.label ?? 'Back'}
          </Link>
        )}
        <div className="space-y-1.5">
          <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">{eyebrow}</p>
          <h1 className="text-[1.75rem] font-bold leading-tight text-ink">{title}</h1>
          {sub && <p className="text-base text-ink-muted">{sub}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}

const ICONS = {
  user: 'M12 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM5 20a7 7 0 0 1 14 0',
  plus: 'M12 5v14M5 12h14',
  home: 'M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z',
  today:
    'M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M9 3v4M15 3v4',
  door: 'M6 20V4h12v16M4 20h16M14 12h.01',
  lock: 'M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3',
} as const;

export function Icon({
  name,
  className = 'h-6 w-6',
}: {
  name: keyof typeof ICONS;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** A big tappable choice: icon, title, one line under it, chevron. */
export function ChoiceCard({
  href,
  icon,
  tone = 'quiet',
  title,
  sub,
}: {
  href: string;
  icon: keyof typeof ICONS;
  tone?: 'ink' | 'primary' | 'quiet';
  title: string;
  sub: string;
}) {
  const badge =
    tone === 'ink'
      ? 'bg-ink text-white'
      : tone === 'primary'
        ? 'bg-primary-tint text-primary'
        : 'bg-surface-2 text-ink';
  return (
    <Link
      href={href}
      className="flex items-start gap-3 rounded-card border border-line bg-surface p-4 hover:bg-surface-2"
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${badge}`}>
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold">{title}</span>
        <span className="block text-base text-ink-muted">{sub}</span>
      </span>
      <span aria-hidden className="self-center text-xl text-ink-faint">
        ›
      </span>
    </Link>
  );
}

/** Quiet note with a lock, e.g. "Only the owner can give a warden access". */
export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-card bg-surface-2 p-3 text-base">
      <Icon name="lock" className="mt-0.5 h-5 w-5 shrink-0 text-ink-muted" />
      <span>{children}</span>
    </p>
  );
}
