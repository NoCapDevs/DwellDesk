import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { BedBoard } from '@/components/BedBoard';
import { businessToday, loadBoard, loadLinkInfo, loadTenantDetails } from '@/lib/bed-board';
import { requireOwner } from '@/lib/session';
import { createBedLink, stopBedLink } from '@/lib/joining-actions';
import { createClient } from '@/lib/supabase/server';
import { EnquiriesLink, EnquiryBanner } from '@/components/EnquiryBanner';
import { loadEnquiryForLink } from '@/lib/enquiries';
import { AddRooms } from './AddRooms';
import { addTenant, changeRent, moveTenant, setLeaving } from './tenant-actions';

export const metadata: Metadata = { title: 'Rooms' };

export default async function OwnerBedsPage({
  searchParams,
}: {
  searchParams: Promise<{ enquiry?: string }>;
}) {
  const ctx = await requireOwner();
  if (!ctx.current) {
    return (
      <Card className="space-y-3">
        <p className="text-lg font-bold">Add your PG first</p>
        <Link href="/owner/setup" className="font-semibold text-primary">
          Add a PG →
        </Link>
      </Card>
    );
  }

  const supabase = await createClient();
  const today = businessToday();
  const floors = await loadBoard(supabase, ctx.current.id);
  const [linkInfo, details, { data: owing, error: owingErr }, enquiry] = await Promise.all([
    loadLinkInfo(supabase, ctx.current.id, true),
    loadTenantDetails(supabase, floors, true, today),
    supabase
      .from('tenancy_balances')
      .select('tenancy_id')
      .eq('property_id', ctx.current.id)
      .gt('due', 0),
    loadEnquiryForLink(supabase, (await searchParams).enquiry),
  ]);
  linkInfo.enquiry = enquiry;
  if (owingErr) throw owingErr;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-ink">Rooms</h1>
        <p className="text-base text-ink-muted">Tap a bed to add a resident or see who stays.</p>
        <EnquiriesLink href="/owner/enquiries" />
      </div>
      {enquiry && <EnquiryBanner enquiry={enquiry} back="/owner/enquiries" />}
      {floors.length === 0 ? (
        <Card>
          <p className="text-base">
            No rooms yet. Add a whole floor at once, like rooms 101-110 with 3 beds each.
          </p>
        </Card>
      ) : (
        <BedBoard
          floors={floors}
          today={today}
          details={details}
          owingTenancyIds={owing.map((o) => o.tenancy_id!)}
          actions={{ addTenant, changeRent, moveTenant, setLeaving }}
          invite={createBedLink}
          stopLink={stopBedLink}
          linkInfo={linkInfo}
          pgName={ctx.current.name}
        />
      )}
      <AddRooms floorNames={floors.map((f) => f.name)} openInitially={floors.length === 0} />
    </div>
  );
}
