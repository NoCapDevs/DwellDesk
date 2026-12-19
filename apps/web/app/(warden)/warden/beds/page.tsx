import type { Metadata } from 'next';
import { Card } from '@dwelldesk/ui';
import { BedBoard } from '@/components/BedBoard';
import { businessToday, loadBoard, loadLinkInfo, loadTenantDetails } from '@/lib/bed-board';
import { requireWarden } from '@/lib/session';
import { createBedLink, stopBedLink } from '@/lib/joining-actions';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Rooms' };

/** Read-only for wardens, no rent. RLS returns only assigned buildings. */
export default async function WardenBedsPage() {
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
  const details = await loadTenantDetails(supabase, floors, false, today);
  const linkInfo = await loadLinkInfo(supabase, ctx.current.id, false);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink">Rooms</h1>
      <BedBoard
        floors={floors}
        today={today}
        details={details}
        invite={createBedLink}
        stopLink={stopBedLink}
        linkInfo={linkInfo}
        pgName={ctx.current.name}
      />
    </div>
  );
}
