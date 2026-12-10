import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Logo } from '@dwelldesk/ui';
import { getSession } from '@/lib/session';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  if (await getSession()) redirect('/');

  return (
    <main className="mx-auto flex min-h-dvh max-w-screen-sm flex-col justify-center gap-6 px-6 py-10">
      <div className="flex items-center gap-3">
        <Logo size={40} />
        <span className="font-heading text-2xl font-extrabold text-brand-900">DwellDesk</span>
      </div>
      <div>
        <h1 className="text-3xl font-extrabold text-brand-900">Sign in</h1>
        <p className="mt-1 text-lg text-ink-muted">For PG owners and wardens.</p>
      </div>
      <LoginForm />
    </main>
  );
}
