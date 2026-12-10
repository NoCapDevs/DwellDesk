import type { Metadata } from 'next';
import { Card } from '@dwelldesk/ui';
import { countBeds, loadFloors, RoomList } from '@/components/RoomList';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Beds' };

/** Read-only for wardens. RLS returns only assigned buildings. */
export default async function WardenBedsPage() {
  const ctx = await requireWarden();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">You haven&apos;t been given a building yet. Ask your owner.</p>
      </Card>
    );
  }
  const supabase = await createClient();
  const floors = await loadFloors(supabase, ctx.current.id);
  const { rooms, beds } = countBeds(floors);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-brand-900">Rooms and beds</h1>
        <p className="text-base text-ink-muted">
          {rooms} rooms · {beds} beds
        </p>
      </div>
      <RoomList floors={floors} />
    </div>
  );
}
