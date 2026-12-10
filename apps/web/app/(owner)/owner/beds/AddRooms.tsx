'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import { parseRoomList, RoomListError } from '@dwelldesk/core';
import { ActionBar, PrimaryButton, Sheet, useToast } from '@dwelldesk/ui';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { ActionForm } from '@/components/ActionForm';
import { addRooms, type AddRoomsSummary } from './actions';

type State = ActionResult<AddRoomsSummary> | null;

function preview(rooms: string, beds: string): string | null {
  if (!rooms.trim()) return null;
  try {
    const n = parseRoomList(rooms).length;
    const b = Number(beds);
    const bedText = Number.isInteger(b) && b > 0 ? `, ${n * b} beds` : '';
    return `${n} ${n === 1 ? 'room' : 'rooms'}${bedText}`;
  } catch (e) {
    return e instanceof RoomListError ? e.message : null;
  }
}

export function AddRooms({
  floorNames,
  openInitially,
}: {
  floorNames: string[];
  openInitially: boolean;
}) {
  const [open, setOpen] = useState(openInitially);
  const [rooms, setRooms] = useState('');
  const [beds, setBeds] = useState('2');
  const [state, action, pending] = useActionState<State, FormData>(addRooms, null);
  const toast = useToast();
  const e = state && !state.ok ? state.fieldErrors : undefined;
  const nextFloor = `Floor ${floorNames.length + 1}`;

  useEffect(() => {
    if (!state?.ok) return;
    const { roomsAdded, bedsAdded, roomsSkipped } = state.data;
    const skipped = roomsSkipped.length ? ` Already there: ${roomsSkipped.join(', ')}.` : '';
    toast(`Added ${roomsAdded} rooms, ${bedsAdded} beds.${skipped}`);
    setOpen(false);
    setRooms('');
  }, [state, toast]);

  const summary = useMemo(() => preview(rooms, beds), [rooms, beds]);

  return (
    <>
      <ActionBar>
        <PrimaryButton onClick={() => setOpen(true)}>Add rooms</PrimaryButton>
      </ActionBar>
      <Sheet open={open} onClose={() => setOpen(false)} title="Add rooms">
        {open && (
          <ActionForm action={action} className="space-y-4" noValidate>
            <TextField
              name="floorName"
              label="Floor"
              hint="Use an existing floor name to add more rooms to it."
              defaultValue={nextFloor}
              list="floor-names"
              error={e?.floorName}
            />
            <datalist id="floor-names">
              {floorNames.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            <TextField
              name="rooms"
              label="Room numbers"
              hint="A range like 101-110, or a list like G1, G2, G5"
              value={rooms}
              onChange={(ev) => setRooms(ev.target.value)}
              autoCapitalize="characters"
              error={e?.rooms}
            />
            <TextField
              name="bedsPerRoom"
              label="Beds in each room"
              type="number"
              inputMode="numeric"
              min={1}
              max={12}
              value={beds}
              onChange={(ev) => setBeds(ev.target.value)}
              error={e?.bedsPerRoom}
            />
            {summary && (
              <p
                className="rounded-xl bg-brand-100 p-3 text-base font-semibold text-brand-900"
                aria-live="polite"
              >
                {summary}
              </p>
            )}
            <FormError message={state && !state.ok && !e ? state.error.message : null} />
            <PrimaryButton type="submit" disabled={pending}>
              {pending ? 'Adding…' : 'Add'}
            </PrimaryButton>
          </ActionForm>
        )}
      </Sheet>
    </>
  );
}
