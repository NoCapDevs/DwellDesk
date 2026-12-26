import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthLayout } from '@/components/AuthLayout';
import { LoginForm } from '@/app/login/LoginForm';
import { OpenCode } from './OpenCode';

export const metadata: Metadata = {
  title: 'DwellDesk',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

/** When a WhatsApp button can't open its page yet: sign in first, or why it won't. */
export default async function ViewStopPage({
  searchParams,
}: {
  searchParams: Promise<{ why?: string; code?: string }>;
}) {
  const { why, code } = await searchParams;
  const valid = code && /^[A-Za-z0-9_-]{32}$/.test(code);
  if (why === 'signed_in' && valid) {
    return (
      <AuthLayout eyebrow="From WhatsApp" title="Opening…">
        <OpenCode code={code} />
      </AuthLayout>
    );
  }
  if (why === 'sign_in' && valid) {
    return (
      <AuthLayout
        eyebrow="From WhatsApp"
        title="Sign in to see this"
        sub="Use the email you use for DwellDesk. We’ll send you a 6-digit code."
      >
        <LoginForm intent="signin" next={`/w?why=signed_in&code=${code}`} />
      </AuthLayout>
    );
  }
  const other = why === 'other';
  return (
    <AuthLayout
      eyebrow="From WhatsApp"
      title={other ? 'This was sent to someone else' : 'This link has stopped working'}
      sub={
        other
          ? 'You’re signed in with a different account, or you no longer look after that PG.'
          : 'Links in our messages last 30 days. Everything is still in DwellDesk.'
      }
    >
      <Link href="/" className="inline-flex min-h-tap items-center font-semibold text-primary">
        Open DwellDesk
      </Link>
    </AuthLayout>
  );
}
