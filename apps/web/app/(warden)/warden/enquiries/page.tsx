import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { EnquiriesScreen } from '@/components/EnquiriesScreen';
import { requireWarden } from '@/lib/session';

export const metadata: Metadata = { title: 'Enquiries' };

export default async function WardenEnquiriesPage() {
  const ctx = await requireWarden();
  if (!ctx.current) redirect('/warden');
  return (
    <EnquiriesScreen
      propertyId={ctx.current.id}
      pgName={ctx.current.name}
      bedsHref="/warden/beds"
    />
  );
}
