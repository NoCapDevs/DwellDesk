import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AreaShell } from '@/components/AreaShell';
import { wardenNav } from '@/lib/navigation';
import { headerLocation, requireWarden } from '@/lib/session';

export default async function WardenLayout({ children }: { children: ReactNode }) {
  const ctx = await requireWarden();
  // First sign-in: say who added them and what they can do (roadmap 1.2).
  if (!ctx.welcomed) redirect('/hello');
  return (
    <AreaShell
      personName={ctx.fullName}
      orgName={ctx.orgName}
      roleLabel="Warden"
      place={headerLocation(ctx)}
      nav={wardenNav}
      properties={ctx.properties}
      currentPropertyId={ctx.current?.id ?? null}
    >
      {children}
    </AreaShell>
  );
}
