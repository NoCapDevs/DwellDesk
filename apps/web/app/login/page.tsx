import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Wordmark } from '@dwelldesk/ui';
import { getSession } from '@/lib/session';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  if (await getSession()) redirect('/');

  return (
    <main className="mx-auto flex min-h-dvh max-w-screen-sm flex-col justify-center gap-6 px-6 py-10">
      <Wordmark size={40} />
      <div>
        <h1 className="text-3xl font-bold text-ink">Sign in</h1>
        <p className="mt-1 text-lg text-ink-muted">For PG owners and wardens.</p>
      </div>
      <LoginForm />
    </main>
  );
}
