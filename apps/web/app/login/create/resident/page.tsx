import type { Metadata } from 'next';
import { AuthLayout, Note } from '@/components/AuthLayout';

export const metadata: Metadata = { title: 'Residents' };

export default function ResidentSignUpPage() {
  return (
    <AuthLayout
      eyebrow="Residents"
      title="Your PG sends you a link"
      sub="Moving into a new bed? Your warden sends you a joining link. Already living there? Use the link shared in your PG’s WhatsApp group."
      back={{ href: '/login/create' }}
    >
      <Note>Open the link and you’ll set things up there. No app to install.</Note>
    </AuthLayout>
  );
}
