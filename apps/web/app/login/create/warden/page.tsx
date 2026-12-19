import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthLayout, Note } from '@/components/AuthLayout';

export const metadata: Metadata = { title: 'Wardens' };

export default function WardenSignUpPage() {
  return (
    <AuthLayout
      eyebrow="Wardens"
      title="No sign-up needed"
      sub="Ask your owner to add your email in DwellDesk (Staff › Add warden). Then sign in with that email."
      back={{ href: '/login/create' }}
    >
      <Note>Only the owner can give a warden access, and can remove it any time.</Note>
      <Link
        href="/login/sign-in"
        className="flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover"
      >
        Sign in
      </Link>
    </AuthLayout>
  );
}
