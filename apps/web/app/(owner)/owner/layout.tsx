import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AreaShell } from '@/components/AreaShell';
import { ownerNav } from '@/lib/navigation';
import { headerLocation, requireOwner } from '@/lib/session';

export default async function OwnerLayout({ children }: { children: ReactNode }) {
  const ctx = await requireOwner();
  // A PG is hidden until it goes live: finish (or start) its five setup steps first.
  if (!ctx.current) redirect('/setup?new=1');
  if (!ctx.current.live) redirect('/setup');
  return (
    <AreaShell
      personName={ctx.fullName}
      orgName={ctx.orgName}
      roleLabel="Owner"
      place={headerLocation(ctx)}
      nav={ownerNav}
      properties={ctx.properties}
      currentPropertyId={ctx.current?.id ?? null}
      menuLinks={[{ href: '/owner/whatsapp', label: 'WhatsApp' }]}
    >
      {children}
    </AreaShell>
  );
}
