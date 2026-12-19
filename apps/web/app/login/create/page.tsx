import type { Metadata } from 'next';
import { AuthLayout, ChoiceCard } from '@/components/AuthLayout';

export const metadata: Metadata = { title: 'Create an account' };

export default function WhoAreYouPage() {
  return (
    <AuthLayout eyebrow="Create an account" title="Who are you?" back={{ href: '/login' }}>
      <div className="space-y-3">
        <ChoiceCard
          href="/login/create/owner"
          icon="home"
          tone="primary"
          title="I own or run a PG"
          sub="Register with your email. Set up in about 10 minutes."
        />
        <ChoiceCard
          href="/login/create/warden"
          icon="today"
          title="I’m a warden"
          sub="Your owner adds your email. You just sign in."
        />
        <ChoiceCard
          href="/login/create/resident"
          icon="door"
          title="I live in a PG"
          sub="You join through the link your PG sends you."
        />
      </div>
    </AuthLayout>
  );
}
