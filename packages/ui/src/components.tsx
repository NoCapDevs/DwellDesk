'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';

const cx = (...parts: (string | false | null | undefined)[]): string =>
  parts.filter(Boolean).join(' ');

// ---------------------------------------------------------------------------
// Logo + header: DwellDesk logo + PG name + location on every screen.
// ---------------------------------------------------------------------------
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="DwellDesk">
      <rect width="32" height="32" rx="8" fill="#0E5E4E" />
      <path d="M8 15.5 16 9l8 6.5V24a1 1 0 0 1-1 1h-5v-5h-4v5H9a1 1 0 0 1-1-1z" fill="#F4F2EC" />
      <circle cx="23.5" cy="9.5" r="3" fill="#F2A93B" />
    </svg>
  );
}

export interface AppHeaderProps {
  pgName: string;
  location: string;
  /** Optional right-side slot, e.g. a property switcher. */
  action?: ReactNode;
}

export function AppHeader({ pgName, location, action }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-20 bg-brand-900 text-white">
      <div className="mx-auto flex max-w-screen-sm items-center gap-3 px-4 py-3">
        <Logo />
        <div className="min-w-0 flex-1">
          <p className="truncate font-heading text-base font-bold leading-tight">{pgName}</p>
          <p className="truncate text-sm leading-tight text-white/75">{location}</p>
        </div>
        {action}
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Bottom navigation. Roles pass only the items they may use ("hide, don't lock").
// ---------------------------------------------------------------------------
export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
}

export function BottomNav({
  items,
  activeHref,
  renderLink,
}: {
  items: readonly NavItem[];
  activeHref: string;
  /** Lets the app pass its router Link without this package importing Next.js. */
  renderLink: (item: NavItem, className: string, children: ReactNode) => ReactNode;
}) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex max-w-screen-sm">
        {items.map((item) => {
          const active = item.href === activeHref;
          return (
            <li key={item.href} className="flex-1">
              {renderLink(
                item,
                cx(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium',
                  active ? 'text-brand-700' : 'text-ink-muted',
                ),
                <>
                  <span aria-hidden className="h-6 w-6">
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                  {active && <span className="sr-only">(current page)</span>}
                </>,
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Buttons. One main action per screen: full width, at the bottom.
// ---------------------------------------------------------------------------
export function PrimaryButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'min-h-12 w-full rounded-xl bg-brand-700 px-4 font-heading text-base font-bold text-white',
        'active:bg-brand-900 disabled:opacity-50',
        'focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-saffron-500',
        className,
      )}
    />
  );
}

export function SecondaryButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'min-h-tap rounded-xl border border-brand-700 bg-surface px-4 text-base font-semibold text-brand-700',
        'active:bg-brand-100 disabled:opacity-50',
        className,
      )}
    />
  );
}

/** Fixed bar for the screen's single main action, above the bottom nav. */
export function ActionBar({
  children,
  aboveNav = true,
}: {
  children: ReactNode;
  aboveNav?: boolean;
}) {
  return (
    <div
      className={cx(
        'fixed inset-x-0 z-10 border-t border-line bg-ground/95 px-4 py-3 backdrop-blur',
        aboveNav ? 'bottom-14' : 'bottom-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]',
      )}
    >
      <div className="mx-auto max-w-screen-sm">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Status pill: colour is always paired with a word.
// ---------------------------------------------------------------------------
export type Tone = 'neutral' | 'good' | 'warn' | 'attention' | 'bad';

const toneClass: Record<Tone, string> = {
  neutral: 'bg-line text-ink',
  good: 'bg-brand-100 text-brand-900',
  warn: 'bg-saffron-100 text-status-reserved',
  attention: 'bg-saffron-100 text-status-notice',
  bad: 'bg-red-100 text-danger',
};

export function StatusPill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-sm font-semibold',
        toneClass[tone],
      )}
    >
      <span aria-hidden className="h-2 w-2 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-card border border-line bg-surface p-4', className)}>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Sheet: bottom sheet built on <dialog> for focus trapping and Esc to close.
// ---------------------------------------------------------------------------
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // tap on backdrop
      }}
      className={cx(
        'm-0 mt-auto max-h-[90dvh] w-full max-w-none rounded-t-3xl bg-surface p-0 text-ink',
        'backdrop:bg-black/40 sm:mx-auto sm:max-w-screen-sm',
      )}
    >
      <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
        <div aria-hidden className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" />
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-tap min-w-tap rounded-full text-ink-muted"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

// ---------------------------------------------------------------------------
// Toasts: short confirmations ("Payment recorded"). Polite live region.
// ---------------------------------------------------------------------------
interface ToastItem {
  id: number;
  message: string;
  tone: 'good' | 'bad';
}

const ToastContext = createContext<((message: string, tone?: 'good' | 'bad') => void) | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const show = useCallback((message: string, tone: 'good' | 'bad' = 'good') => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-16 z-50 flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((t) => (
          <p
            key={t.id}
            className={cx(
              'pointer-events-auto w-full max-w-screen-sm rounded-xl px-4 py-3 text-base font-medium text-white shadow-lg',
              t.tone === 'good' ? 'bg-brand-900' : 'bg-danger',
            )}
          >
            {t.message}
          </p>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): (message: string, tone?: 'good' | 'bad') => void {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
