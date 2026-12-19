import type { Metadata } from 'next';
import { Card } from '@dwelldesk/ui';
import { ResidentsWeekScreen } from '@/components/ResidentsWeek';
import { businessToday } from '@/lib/bed-board';
import { monthName } from '@/lib/month';
import { loadResidentsWeek } from '@/lib/residents-week';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { viewId } from '../approvals/[tenancyId]/actions';

export const metadata: Metadata = { title: 'Existing residents' };

export default async function OwnerResidentsPage() {
  const ctx = await requireOwner();
  const supabase = await createClient();
  const week = ctx.current ? await loadResidentsWeek(supabase, ctx.current.id) : null;
  if (!week || week.locked) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-ink">Existing residents</h1>
        <Card className="text-base text-ink-muted">
          {week?.locked
            ? 'Resident list locked. Everyone confirmed is on DwellDesk. New people join with a bed link.'
            : 'Nothing to check: this PG has no residents’ link.'}
        </Card>
      </div>
    );
  }
  return (
    <ResidentsWeekScreen
      week={week}
      pgName={ctx.current!.name}
      monthName={monthName(businessToday())}
      isOwner
      ownerName={ctx.fullName}
      viewId={viewId}
    />
  );
}
