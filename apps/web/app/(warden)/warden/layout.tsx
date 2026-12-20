import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AreaShell } from '@/components/AreaShell';
import { AuthLayout } from '@/components/AuthLayout';
import { signOut } from '@/app/login/actions';
import { wardenNav } from '@/lib/navigation';
import { headerLocation, requireWarden } from '@/lib/session';

export default async function WardenLayout({ children }: { children: ReactNode }) {
  const ctx = await requireWarden();
  // First sign-in: say who added them and what they can do (roadmap 1.2).
  if (!ctx.welcomed) redirect('/hello');
  if (!ctx.current) return <NotOpenYet orgName={ctx.orgName} />;
  return (
    <AreaShell
      personName={ctx.fullName}
      orgName={ctx.orgName}
      roleLabel="Warden"
      place={headerLocation(ctx)}
      nav={wardenNav}
      properties={ctx.properties}
      currentPropertyId={ctx.current?.id ?? null}
      menuLinks={[{ href: '/warden/whatsapp', label: 'WhatsApp' }]}
    >
      {children}
    </AreaShell>
  );
}

/** The warden's PG is still in setup: nothing to show until the owner goes live. */
function NotOpenYet({ orgName }: { orgName: string }) {
  return (
    <AuthLayout
      eyebrow="Not open yet"
      title={`${orgName} is still being set up`}
      sub="Your owner is adding rooms and rent. You'll see everything here as soon as they go live."
    >
      <form action={signOut}>
        <button type="submit" className="min-h-tap text-base font-semibold text-primary">
          Sign out
        </button>
      </form>
    </AuthLayout>
  );
}
