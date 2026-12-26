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

/*
 * Design Lock V4. Spec: docs/specs/2026-12-19-design-v4/spec.md
 * Phones below 900px get a top bar and a bottom nav; wider screens get a left sidebar.
 */

// ---------------------------------------------------------------------------
// Wordmark: "dwelldesk" with a terracotta lintel over "ll". There is no symbol.
// ---------------------------------------------------------------------------
export function Wordmark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cx('wordmark', className)}
      style={{ fontSize: Math.round(size * 0.78) }}
      role="img"
      aria-label="DwellDesk"
    >
      dwe<span className="ll">ll</span>desk
    </span>
  );
}

const PIN = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
    className="h-5 w-5 shrink-0 text-ink-muted"
  >
    <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </svg>
);

export interface AppHeaderProps {
  /** The PG on screen: "Sunrise Koramangala · Bengaluru". */
  place: ReactNode;
  /** Right-hand slot, e.g. the account / PG menu. */
  action?: ReactNode;
  /** Staff areas show the wordmark in the sidebar on wide screens. */
  withSidebar?: boolean;
}

/** Top bar: DwellDesk + PG name + location on every screen (mission). */
export function AppHeader({ place, action, withSidebar = false }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-ground/95 backdrop-blur">
      <div
        className={cx(
          'mx-auto flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2 pt-3',
          'min-[900px]:flex-nowrap min-[900px]:px-8 min-[900px]:py-3',
          !withSidebar && 'max-w-[1120px]',
        )}
      >
        <span className={cx('flex-1', withSidebar && 'min-[900px]:hidden')}>
          <Wordmark size={22} />
        </span>
        <div className="order-last flex w-full min-w-0 items-center gap-1.5 min-[900px]:order-none min-[900px]:w-auto min-[900px]:flex-1">
          <span className="hidden min-[900px]:inline">{PIN}</span>
          <p className="truncate text-base font-bold leading-tight">{place}</p>
        </div>
        {action}
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Navigation. Roles pass only the items they may use ("hide, don't lock").
// ---------------------------------------------------------------------------
export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
}

type RenderLink = (item: NavItem, className: string, children: ReactNode) => ReactNode;

/** Phone navigation, hidden from 900px (the sidebar takes over). */
export function BottomNav({
  items,
  activeHref,
  renderLink,
}: {
  items: readonly NavItem[];
  activeHref: string;
  /** Lets the app pass its router Link without this package importing Next.js. */
  renderLink: RenderLink;
}) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] pt-1.5 min-[900px]:hidden"
    >
      <ul className="mx-auto flex max-w-screen-sm">
        {items.map((item) => {
          const active = item.href === activeHref;
          return (
            <li key={item.href} className="flex-1">
              {renderLink(
                item,
                cx(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-md text-xs font-semibold',
                  active ? 'text-ink' : 'text-ink-faint',
                ),
                <>
                  <span aria-hidden className={cx('h-6 w-6', active && 'text-primary')}>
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

/** Desktop navigation: wordmark, links, and an account card at the bottom. */
export function SideNav({
  items,
  activeHref,
  renderLink,
  footer,
}: {
  items: readonly NavItem[];
  activeHref: string;
  renderLink: RenderLink;
  footer?: ReactNode;
}) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-62 shrink-0 flex-col gap-2 border-r border-line bg-ground px-4 py-6 min-[900px]:flex">
      <div className="mb-6 px-3">
        <Wordmark size={34} />
      </div>
      <nav aria-label="Main">
        <ul className="space-y-1">
          {items.map((item) => {
            const active = item.href === activeHref;
            return (
              <li key={item.href}>
                {renderLink(
                  item,
                  cx(
                    'flex min-h-11 items-center gap-3 rounded-md px-3 text-base font-semibold',
                    active ? 'bg-surface-2 text-ink' : 'text-ink-muted hover:bg-surface-2',
                  ),
                  <>
                    <span aria-hidden className={cx('h-6 w-6', active && 'text-primary')}>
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
      {footer && <div className="mt-auto">{footer}</div>}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Buttons. One main action per screen: full width at the bottom on phones.
// ---------------------------------------------------------------------------
export function PrimaryButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'min-h-12 w-full rounded-md bg-primary px-4 text-base font-semibold text-white',
        'hover:bg-primary-hover active:scale-[.98] disabled:opacity-45',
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
        'min-h-tap rounded-md border border-line-strong bg-surface px-4 text-base font-semibold text-ink',
        'hover:bg-surface-2 active:scale-[.98] disabled:opacity-45',
        className,
      )}
    />
  );
}

/** The screen's single main action: fixed above the bottom nav on phones, in flow on desktop. */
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
        aboveNav ? 'bottom-[4.5rem]' : 'bottom-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]',
        'min-[900px]:static min-[900px]:mt-6 min-[900px]:border-0 min-[900px]:bg-transparent min-[900px]:p-0 min-[900px]:backdrop-blur-none',
      )}
    >
      <div className="mx-auto max-w-screen-sm min-[900px]:mx-0">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Status pill: colour is always paired with a word.
// ---------------------------------------------------------------------------
export type Tone = 'neutral' | 'good' | 'warn' | 'attention' | 'bad' | 'info' | 'maint';

const toneClass: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-ink-muted',
  good: 'bg-ok-tint text-ok',
  warn: 'bg-notice-tint text-notice',
  attention: 'bg-due-tint text-due',
  bad: 'bg-danger-tint text-danger',
  info: 'bg-info-tint text-info',
  maint: 'bg-maint-tint text-maint',
};

export function StatusPill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-sm font-bold',
        toneClass[tone],
      )}
    >
      <span aria-hidden className="h-2 w-2 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function Card({
  children,
  className,
  id,
}: {
  children: ReactNode;
  className?: string;
  /** For links straight to it. */
  id?: string;
}) {
  return (
    <section id={id} className={cx('rounded-card border border-line bg-surface p-4', className)}>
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
        'm-0 mt-auto max-h-[88dvh] w-full max-w-none rounded-t-[20px] bg-ground p-0 text-ink shadow-sheet',
        'backdrop:bg-ink/40 sm:mx-auto sm:max-w-screen-sm',
        // Wide screens: a drawer on the right.
        'min-[900px]:mr-0 min-[900px]:ml-auto min-[900px]:mt-0 min-[900px]:h-dvh min-[900px]:max-h-none min-[900px]:w-[460px] min-[900px]:max-w-[460px] min-[900px]:rounded-none',
      )}
    >
      <div className="px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-2 min-[900px]:p-6">
        <div
          aria-hidden
          className="mx-auto mb-3 mt-1 h-1 w-10 rounded-full bg-line-strong min-[900px]:hidden"
        />
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-tap min-w-tap rounded-md border border-line bg-surface text-ink"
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
        className="pointer-events-none fixed inset-x-0 top-20 z-50 flex flex-col items-center gap-2 px-4 min-[900px]:bottom-6 min-[900px]:top-auto"
      >
        {toasts.map((t) => (
          <p
            key={t.id}
            className={cx(
              'pointer-events-auto w-full max-w-[480px] rounded-md px-4 py-3 text-base font-medium text-white shadow-pop',
              t.tone === 'good' ? 'bg-ink' : 'bg-danger',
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
