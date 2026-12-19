import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SecondaryButton } from '@dwelldesk/ui';
import { AuthLayout } from '@/components/AuthLayout';
import { signOut } from '@/app/login/actions';
import { getSession, homeFor } from '@/lib/session';
import { OwnerDetailsForm } from './WelcomeForm';

export const metadata: Metadata = { title: 'Your account' };

const button =
  'flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover';

/**
 * After a code, when the account can't simply be opened (spec: 2026-12-19-accounts):
 * owner details, "you already have an account", or "no account for this login".
 */
export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ as?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/login');
  const asOwner = (await searchParams).as === 'owner';
  const who = session.email ?? 'this login';

  if (session.context) {
    if (!asOwner) redirect(homeFor(session.context.role));
    return (
      <AuthLayout
        eyebrow="Create an account · Owner"
        title="You already have an account"
        sub={`${who} is ${session.context.fullName || 'already on DwellDesk'}${session.context.fullName ? '’s login' : ''}.`}
      >
        <Link href="/" className={button}>
          Sign in instead
        </Link>
        <p className="text-sm text-ink-muted">
          Adding another PG? Sign in, then use “Add a PG” on the PG tab. One account holds all your
          PGs.
        </p>
      </AuthLayout>
    );
  }

  if (asOwner) {
    return (
      <AuthLayout
        eyebrow="Create an account · Owner"
        title="Almost there"
        sub="Just the basics. Rooms and rent come next."
      >
        <OwnerDetailsForm />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      eyebrow="Sign in"
      title="No account for this login"
      sub={
        <>
          We couldn’t find anything for <b className="text-ink">{who}</b>.
        </>
      }
    >
      <div className="space-y-3">
        <Link href="/welcome?as=owner" className={button}>
          Create an owner account
        </Link>
        <form action={signOut}>
          <input type="hidden" name="next" value="sign-in" />
          <SecondaryButton type="submit" className="w-full">
            Try another email
          </SecondaryButton>
        </form>
      </div>
      <p className="text-sm text-ink-muted">
        A warden? Ask your owner to add this email. A resident? Open the link your PG sent you.
      </p>
    </AuthLayout>
  );
}
