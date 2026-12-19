import type { ReactNode } from 'react';
import { AreaShell } from '@/components/AreaShell';
import { wardenNav } from '@/lib/navigation';
import { headerLocation, requireWarden } from '@/lib/session';

export default async function WardenLayout({ children }: { children: ReactNode }) {
  const ctx = await requireWarden();
  return (
    <AreaShell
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
