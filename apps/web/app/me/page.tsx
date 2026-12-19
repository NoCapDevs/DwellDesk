import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthLayout } from '@/components/AuthLayout';
import { TenantHome } from '@/components/TenantHome';
import { signOut } from '@/app/login/actions';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = {
  title: 'My stay',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

/** Resident page behind sign-in (roadmap 1.16): their stay, current first. */
export default async function MePage({
  searchParams,
}: {
  searchParams: Promise<{ stay?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/login/sign-in');
  const supabase = await createClient();
  const { data: stays, error } = await supabase.rpc('my_stays');
  if (error) throw error;
  if (!stays.length) {
    if (session.context) redirect('/');
    return (
      <AuthLayout
        eyebrow="My stay"
        title="No stay on this account yet"
        sub="When your PG sends you a joining link, open it and sign in with this email."
      >
        <form action={signOut}>
          <button type="submit" className="min-h-tap text-base font-semibold text-primary">
            Sign out
          </button>
        </form>
      </AuthLayout>
    );
  }
  const { stay } = await searchParams;
  const current = stays.find((s) => s.tenancy_id === stay) ?? stays[0]!;
  const { data: token, error: tErr } = await supabase.rpc('my_stay_token', {
    p_tenancy_id: current.tenancy_id,
  });
  if (tErr) throw tErr;

  const top = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {stays.length > 1 ? (
        <nav aria-label="Your stays" className="flex flex-wrap gap-2">
          {stays.map((s) => (
            <Link
              key={s.tenancy_id}
              href={`/me?stay=${s.tenancy_id}`}
              aria-current={s.tenancy_id === current.tenancy_id ? 'page' : undefined}
              className="min-h-tap content-center rounded-full border border-line px-3 text-sm font-semibold aria-[current=page]:border-ink aria-[current=page]:bg-ink aria-[current=page]:text-white"
            >
              {s.pg_name}
              {s.current ? '' : ' (past)'}
            </Link>
          ))}
        </nav>
      ) : (
        <span />
      )}
      <form action={signOut}>
        <button type="submit" className="min-h-tap text-base font-semibold text-ink-muted">
          Sign out
        </button>
      </form>
    </div>
  );
  return <TenantHome token={token} signedIn top={top} />;
}
