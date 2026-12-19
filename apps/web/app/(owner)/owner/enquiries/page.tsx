import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { EnquiriesScreen } from '@/components/EnquiriesScreen';
import { requireOwner } from '@/lib/session';

export const metadata: Metadata = { title: 'Enquiries' };

export default async function OwnerEnquiriesPage() {
  const ctx = await requireOwner();
  if (!ctx.current) redirect('/owner');
  return (
    <EnquiriesScreen propertyId={ctx.current.id} pgName={ctx.current.name} bedsHref="/owner/beds" />
  );
}
