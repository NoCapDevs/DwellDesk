import type { Metadata } from 'next';
import { TenantHome } from '@/components/TenantHome';

export const metadata: Metadata = {
  title: 'Your rent',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

/** Tenant page (roadmap 1.15): a personal link, no app, no login. */
export default async function TenantPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TenantHome token={token} />;
}
