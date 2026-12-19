import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthLayout, ChoiceCard } from '@/components/AuthLayout';
import { getSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Welcome' };

/** Welcome: Sign in · Create an account (roadmap 1.1). */
export default async function WelcomePage() {
  if ((await getSession())?.context) redirect('/');
  return (
    <AuthLayout
      eyebrow="Welcome"
      title="Welcome to DwellDesk"
      sub="Rent, rooms and residents for PGs and hostels."
    >
      <div className="space-y-3">
        <ChoiceCard
          href="/login/sign-in"
          icon="user"
          tone="ink"
          title="Sign in"
          sub="We’ll recognise you and open the right place"
        />
        <ChoiceCard
          href="/login/create"
          icon="plus"
          tone="primary"
          title="Create an account"
          sub="Register your PG or hostel"
        />
      </div>
    </AuthLayout>
  );
}
