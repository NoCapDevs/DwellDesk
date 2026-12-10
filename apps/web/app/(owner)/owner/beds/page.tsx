import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { countBeds, loadFloors, RoomList } from '@/components/RoomList';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { AddRooms } from './AddRooms';

export const metadata: Metadata = { title: 'Beds' };

export default async function OwnerBedsPage() {
  const ctx = await requireOwner();
  if (!ctx.current) {
    return (
      <Card className="space-y-3">
        <p className="text-lg font-bold">Add your building first</p>
        <Link href="/owner/setup" className="font-semibold text-brand-700">
          Add a building →
        </Link>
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
      {floors.length === 0 ? (
        <Card>
          <p className="text-base">
            No rooms yet. Add a whole floor at once, like rooms 101-110 with 3 beds each.
          </p>
        </Card>
      ) : (
        <RoomList floors={floors} />
      )}
      <AddRooms floorNames={floors.map((f) => f.name)} openInitially={floors.length === 0} />
    </div>
  );
}
