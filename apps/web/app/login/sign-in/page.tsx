import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthLayout } from '@/components/AuthLayout';
import { PHONE_SIGN_IN_ENABLED } from '@/lib/auth-config';
import { getSession } from '@/lib/session';
import { LoginForm } from '../LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage() {
  if ((await getSession())?.context) redirect('/');
  return (
    <AuthLayout
      eyebrow="Sign in"
      title={PHONE_SIGN_IN_ENABLED ? 'Your email or mobile number' : 'Your email'}
      sub="We’ll send you a 6-digit code."
      back={{ href: '/login' }}
    >
      <LoginForm intent="signin" />
    </AuthLayout>
  );
}
