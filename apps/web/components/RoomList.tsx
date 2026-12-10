import { Card, StatusPill } from '@dwelldesk/ui';
import type { Supabase } from '@/lib/supabase/server';

export async function loadFloors(supabase: Supabase, propertyId: string) {
  const { data, error } = await supabase
    .from('floors')
    .select('id, name, sort, rooms(id, name, sort, beds(id, label, blocked))')
    .eq('property_id', propertyId)
    .order('sort')
    .order('sort', { referencedTable: 'rooms' })
    .order('label', { referencedTable: 'rooms.beds' });
  if (error) throw error;
  return data;
}

export type Floors = Awaited<ReturnType<typeof loadFloors>>;

export function countBeds(floors: Floors) {
  let rooms = 0;
  let beds = 0;
  for (const f of floors) {
    rooms += f.rooms.length;
    for (const r of f.rooms) beds += r.beds.length;
  }
  return { rooms, beds };
}

/** Floors → rooms → beds. Bed status (vacant/occupied…) arrives with the bed board (1.4). */
export function RoomList({ floors }: { floors: Floors }) {
  return (
    <div className="space-y-4">
      {floors.map((floor) => (
        <section key={floor.id} aria-labelledby={`floor-${floor.id}`}>
          <h2 id={`floor-${floor.id}`} className="mb-2 text-lg font-bold text-brand-900">
            {floor.name}{' '}
            <span className="text-base font-normal text-ink-muted">
              · {floor.rooms.length} {floor.rooms.length === 1 ? 'room' : 'rooms'}
            </span>
          </h2>
          <ul className="grid grid-cols-2 gap-2">
            {floor.rooms.map((room) => (
              <li key={room.id}>
                <Card className="p-3">
                  <p className="num text-lg font-bold">Room {room.name}</p>
                  <p className="text-sm text-ink-muted">
                    {room.beds.length} {room.beds.length === 1 ? 'bed' : 'beds'}:{' '}
                    {room.beds.map((b) => b.label).join(', ')}
                  </p>
                  {room.beds.some((b) => b.blocked) && (
                    <div className="mt-1">
                      <StatusPill tone="bad">Bed blocked</StatusPill>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
