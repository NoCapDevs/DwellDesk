import type { Metadata } from 'next';
import Link from 'next/link';
import { AppHeader, Card } from '@dwelldesk/ui';
import { ReceiptView } from '@/components/Receipt';
import { loadTenantReceipt } from '@/lib/receipt';

export const metadata: Metadata = {
  title: 'Receipt',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

export default async function TenantReceiptPage({
  params,
}: {
  params: Promise<{ token: string; paymentId: string }>;
}) {
  const { token, paymentId } = await params;
  const r = await loadTenantReceipt(token, paymentId);
  return (
    <>
      <div className="print:hidden">
        <AppHeader pgName={r?.pgName ?? 'DwellDesk'} location={r?.building ?? 'Your PG'} />
      </div>
      <main className="mx-auto max-w-screen-sm space-y-4 px-4 pb-16 pt-4">
        <Link href={`/t/${token}`} className="text-base font-semibold text-brand-700 print:hidden">
          ← Your rent
        </Link>
        {r ? (
          <ReceiptView r={r} />
        ) : (
          <Card>
            <p className="text-base">This receipt isn&apos;t available. Ask your PG.</p>
          </Card>
        )}
      </main>
    </>
  );
}
