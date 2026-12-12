'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppHeader, BottomNav, type NavItem } from '@dwelldesk/ui';
import { HeaderMenu, type PropertyOption } from './HeaderMenu';

export function AreaShell({
  pgName,
  location,
  nav,
  properties,
  currentPropertyId,
  children,
}: {
  pgName: string;
  location: string;
  nav: readonly NavItem[];
  properties: readonly PropertyOption[];
  currentPropertyId: string | null;
  children: ReactNode;
}) {
  // Pages that live under another tab than their URL suggests.
  const raw = usePathname();
  const pathname = raw.startsWith('/owner/privacy') ? '/owner/setup' : raw;
  // Longest matching prefix wins, so /owner/beds/12 highlights "Beds", not "Home".
  const active =
    [...nav].sort((a, b) => b.href.length - a.href.length).find((i) => pathname.startsWith(i.href))
      ?.href ?? '';

  return (
    <>
      <AppHeader
        pgName={pgName}
        location={location}
        action={<HeaderMenu properties={properties} currentPropertyId={currentPropertyId} />}
      />
      <main className="mx-auto max-w-screen-sm px-4 pb-40 pt-4">{children}</main>
      <BottomNav
        items={nav}
        activeHref={active}
        renderLink={(item, className, inner) => (
          <Link
            href={item.href}
            className={className}
            aria-current={item.href === active ? 'page' : undefined}
          >
            {inner}
          </Link>
        )}
      />
    </>
  );
}
