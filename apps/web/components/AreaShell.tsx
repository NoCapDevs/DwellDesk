'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { AppHeader, BottomNav, SideNav, type NavItem } from '@dwelldesk/ui';
import { HeaderMenu, type PropertyOption } from './HeaderMenu';

/** Staff shell: top bar + bottom nav on phones, sidebar on wide screens (Design Lock V4). */
export function AreaShell({
  personName,
  orgName,
  roleLabel,
  place,
  nav,
  properties,
  currentPropertyId,
  menuLinks,
  children,
}: {
  personName: string;
  orgName: string;
  roleLabel: string;
  place: string;
  nav: readonly NavItem[];
  properties: readonly PropertyOption[];
  currentPropertyId: string | null;
  menuLinks?: readonly { href: string; label: string }[];
  children: ReactNode;
}) {
  // Re-check access every minute: a removed warden is moved out without reloading.
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(timer);
  }, [router]);

  // Pages that live under another tab than their URL suggests.
  const raw = usePathname();
  const pathname = raw.startsWith('/owner/privacy') ? '/owner/setup' : raw;
  // Longest matching prefix wins, so /owner/beds/12 highlights "Rooms", not "Home".
  const active =
    [...nav].sort((a, b) => b.href.length - a.href.length).find((i) => pathname.startsWith(i.href))
      ?.href ?? '';
  const renderLink = (item: NavItem, className: string, inner: ReactNode) => (
    <Link
      href={item.href}
      className={className}
      aria-current={item.href === active ? 'page' : undefined}
    >
      {inner}
    </Link>
  );

  return (
    <div className="min-[900px]:flex">
      <SideNav
        items={nav}
        activeHref={active}
        renderLink={renderLink}
        footer={
          <div className="rounded-card bg-surface-2 p-3">
            <p className="truncate text-base font-bold">{personName || orgName}</p>
            <p className="truncate text-sm text-ink-muted">
              {roleLabel} · {orgName}
            </p>
          </div>
        }
      />
      <div className="min-w-0 flex-1">
        <AppHeader
          withSidebar
          place={place}
          action={
            <HeaderMenu
              properties={properties}
              currentPropertyId={currentPropertyId}
              links={menuLinks ?? []}
            />
          }
        />
        <main className="mx-auto w-full max-w-[1120px] px-4 pb-44 pt-4 min-[900px]:px-8 min-[900px]:pb-12 min-[900px]:pt-8">
          <div className="max-w-3xl">{children}</div>
        </main>
      </div>
      <BottomNav items={nav} activeHref={active} renderLink={renderLink} />
    </div>
  );
}
