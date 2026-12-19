import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Card } from '@dwelldesk/ui';
import { FillThisBed } from '@/components/FillThisBed';
import { noteBedAlert, noteReferralAsk } from '@/lib/fill-bed-actions';
import { loadFillBed } from '@/lib/fill-bed';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Fill this bed' };

/** Fill this bed (roadmap 1.10). Owner only. */
export default async function FillBedPage({ params }: { params: Promise<{ bedId: string }> }) {
  const ctx = await requireOwner();
  if (!ctx.current) redirect('/owner');
  const { bedId } = await params;
  const supabase = await createClient();
  const view = await loadFillBed(supabase, bedId);
  if (!view) notFound();
  if (!view.opening) {
    return (
      <Card className="space-y-2">
        <p className="text-lg font-bold">This bed isn’t opening</p>
        <p className="text-base">Nobody has a last day set here, or the next resident is booked.</p>
        <Link href="/owner" className="font-semibold text-primary">
          Back to home →
        </Link>
      </Card>
    );
  }
  const { data: token, error } = await supabase.rpc('enquiry_token', {
    p_property_id: ctx.current.id,
  });
  if (error) throw error;
  return (
    <FillThisBed
      bedId={bedId}
      view={view}
      pgName={ctx.current.name}
      deskToken={token}
      alert={noteBedAlert}
      ask={noteReferralAsk}
    />
  );
}
