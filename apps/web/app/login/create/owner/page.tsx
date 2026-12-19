import type { Metadata } from 'next';
import { AuthLayout } from '@/components/AuthLayout';
import { LoginForm } from '../../LoginForm';

export const metadata: Metadata = { title: 'Create an account' };

export default function OwnerSignUpPage() {
  return (
    <AuthLayout
      eyebrow="Create an account · Owner"
      title="Your email"
      sub="This becomes your login. We’ll send a code to check it’s yours."
      back={{ href: '/login/create' }}
    >
      <LoginForm intent="owner" />
    </AuthLayout>
  );
}
