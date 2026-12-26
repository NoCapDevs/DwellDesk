import type { Metadata } from 'next';
import { Card } from '@dwelldesk/ui';
import { BedBoard } from '@/components/BedBoard';
import { businessToday, loadBoard, loadLinkInfo, loadTenantDetails } from '@/lib/bed-board';
import { loadRentOwed } from '@/lib/rent-owed';
import { requireWarden } from '@/lib/session';
import { createBedLink, stopBedLink } from '@/lib/joining-actions';
import { createClient } from '@/lib/supabase/server';
import { EnquiriesLink, EnquiryBanner } from '@/components/EnquiryBanner';
import { loadEnquiryForLink } from '@/lib/enquiries';

export const metadata: Metadata = { title: 'Rooms' };

/** Read-only for wardens: what each resident owes, but no totals. RLS returns only assigned buildings. */
export default async function WardenBedsPage({
  searchParams,
}: {
  searchParams: Promise<{ enquiry?: string }>;
}) {
  const ctx = await requireWarden();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">You haven&apos;t been given a PG yet. Ask your owner.</p>
      </Card>
    );
  }
  const supabase = await createClient();
  const today = businessToday();
  const floors = await loadBoard(supabase, ctx.current.id);
  const [details, linkInfo, owed] = await Promise.all([
    loadTenantDetails(supabase, floors, false, today),
    loadLinkInfo(supabase, ctx.current.id, false),
    loadRentOwed(supabase, ctx.current.id),
  ]);
  for (const o of owed) if (details[o.tenancyId]) details[o.tenancyId]!.owes = o.due;
  const enquiry = await loadEnquiryForLink(supabase, (await searchParams).enquiry);
  linkInfo.enquiry = enquiry;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-ink">Rooms</h1>
        <EnquiriesLink href="/warden/enquiries" />
      </div>
      {enquiry && <EnquiryBanner enquiry={enquiry} back="/warden/enquiries" />}
      <BedBoard
        floors={floors}
        today={today}
        details={details}
        owingTenancyIds={owed.map((o) => o.tenancyId)}
        invite={createBedLink}
        stopLink={stopBedLink}
        linkInfo={linkInfo}
        pgName={ctx.current.name}
      />
    </div>
  );
}
