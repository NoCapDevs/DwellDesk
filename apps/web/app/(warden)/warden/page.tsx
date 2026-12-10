import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { countBeds, loadFloors } from '@/components/RoomList';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Today' };

// Warden home — few screens, big buttons. No money totals here, ever.
export default async function WardenHome() {
  const ctx = await requireWarden();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">You haven&apos;t been given a building yet. Ask your owner.</p>
      </Card>
    );
  }
  const supabase = await createClient();
  const { rooms, beds } = countBeds(await loadFloors(supabase, ctx.current.id));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-brand-900">Today</h1>
      <Link href="/warden/beds" className="block">
        <Card>
          <p className="font-heading text-base font-bold">{ctx.current.name}</p>
          <p className="text-base text-ink-muted">
            {rooms} rooms · {beds} beds
          </p>
        </Card>
      </Link>
      <Card>
        <p className="font-heading text-base font-bold">Coming next</p>
        <p className="text-base text-ink-muted">
          Joining links, cash entries and complaints will show here.
        </p>
      </Card>
    </div>
  );
}
