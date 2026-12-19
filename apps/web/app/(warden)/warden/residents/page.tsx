import type { Metadata } from 'next';
import { Card } from '@dwelldesk/ui';
import { ResidentsWeekScreen } from '@/components/ResidentsWeek';
import { businessToday } from '@/lib/bed-board';
import { monthName } from '@/lib/month';
import { loadResidentsWeek } from '@/lib/residents-week';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Existing residents' };

/** Wardens check and add residents; only the owner locks and sees ID photos. */
export default async function WardenResidentsPage() {
  const ctx = await requireWarden();
  const supabase = await createClient();
  const week = ctx.current ? await loadResidentsWeek(supabase, ctx.current.id) : null;
  if (!week || week.locked) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-ink">Existing residents</h1>
        <Card className="text-base text-ink-muted">
          {week?.locked ? 'Resident list locked.' : 'Nothing to check for this PG.'}
        </Card>
      </div>
    );
  }
  return (
    <ResidentsWeekScreen
      week={week}
      pgName={ctx.current!.name}
      monthName={monthName(businessToday())}
      isOwner={false}
      ownerName="The owner"
      viewId={null}
    />
  );
}
