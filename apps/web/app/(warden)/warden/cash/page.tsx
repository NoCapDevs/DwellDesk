import type { Metadata } from 'next';
import { Card } from '@dwelldesk/ui';
import { RentDeskWarden } from '@/components/WardenRentDesk';
import { loadWardenDesk } from '@/lib/rent-desk';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { recordCash, replyToFlag } from './actions';

export const metadata: Metadata = { title: 'Rent desk' };

export default async function WardenRentDeskPage() {
  const ctx = await requireWarden();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">You haven&apos;t been given a PG yet. Ask your owner.</p>
      </Card>
    );
  }
  const desk = await loadWardenDesk(await createClient(), ctx.current.id);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-ink">Rent desk</h1>
        <p className="text-base text-ink-muted">
          Record the cash you get. The owner approves every payment.
        </p>
      </div>
      <RentDeskWarden desk={desk} actions={{ record: recordCash, reply: replyToFlag }} />
    </div>
  );
}
