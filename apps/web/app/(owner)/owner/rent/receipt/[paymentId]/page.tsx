import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ReceiptView } from '@/components/Receipt';
import { loadOwnerReceipt } from '@/lib/receipt';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Receipt' };

export default async function OwnerReceiptPage({
  params,
}: {
  params: Promise<{ paymentId: string }>;
}) {
  const { paymentId } = await params;
  await requireOwner();
  const r = await loadOwnerReceipt(await createClient(), paymentId);
  if (!r) notFound();
  return (
    <div className="space-y-4">
      <Link href="/owner/rent" className="text-base font-semibold text-brand-700 print:hidden">
        ← Rent
      </Link>
      <ReceiptView r={r} />
    </div>
  );
}
