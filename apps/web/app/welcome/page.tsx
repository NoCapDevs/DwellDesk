import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Logo } from '@dwelldesk/ui';
import { getSession, homeFor } from '@/lib/session';
import { signOut } from '../login/actions';
import { WelcomeForm } from './WelcomeForm';

export const metadata: Metadata = { title: 'Welcome' };

/** First login for a new owner: name the PG. */
export default async function WelcomePage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.context) redirect(homeFor(session.context.role));

  return (
    <main className="mx-auto flex min-h-dvh max-w-screen-sm flex-col justify-center gap-6 px-6 py-10">
      <Logo size={40} />
      <div>
        <h1 className="text-3xl font-extrabold text-brand-900">Welcome to DwellDesk</h1>
        <p className="mt-1 text-lg text-ink-muted">
          Let&apos;s set up your PG. If you&apos;re a warden, ask your owner to add your number or
          email first.
        </p>
      </div>
      <WelcomeForm />
      <form action={signOut}>
        <button type="submit" className="min-h-tap text-base font-semibold text-brand-700">
          Sign in with a different number or email
        </button>
      </form>
    </main>
  );
}
