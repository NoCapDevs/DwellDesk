'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { MAX_BEDS_PER_ROOM, parseRoomList, RoomListError } from '@dwelldesk/core';
import { fail, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

const schema = z.object({
  floorName: z.string().trim().min(1, 'Enter the floor name, like "Floor 1"').max(40),
  rooms: z.string().trim().min(1, 'Enter room numbers, like 101-110'),
  bedsPerRoom: z.coerce
    .number()
    .int('Enter a whole number')
    .min(1, 'At least 1 bed')
    .max(MAX_BEDS_PER_ROOM, `At most ${MAX_BEDS_PER_ROOM} beds`),
});

export interface AddRoomsSummary {
  roomsAdded: number;
  bedsAdded: number;
  roomsSkipped: string[];
}

const summarySchema = z.object({
  rooms_added: z.number(),
  beds_added: z.number(),
  rooms_skipped: z.array(z.string()),
});

export async function addRooms(
  _prev: ActionResult<AddRoomsSummary> | null,
  form: FormData,
): Promise<ActionResult<AddRoomsSummary> | null> {
  const ctx = await requireOwner();
  if (!ctx.current) return fail('no_property', 'Add a building first.');

  const parsed = schema.safeParse({
    floorName: form.get('floorName'),
    rooms: form.get('rooms'),
    bedsPerRoom: form.get('bedsPerRoom'),
  });
  if (!parsed.success) return fromZod(parsed.error);

  let names: string[];
  try {
    names = parseRoomList(parsed.data.rooms);
  } catch (e) {
    if (e instanceof RoomListError) return fail('invalid_input', e.message, { rooms: e.message });
    throw e;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('add_rooms_bulk', {
    p_property_id: ctx.current.id,
    p_floor_name: parsed.data.floorName,
    p_rooms: names.map((name) => ({ name, beds: parsed.data.bedsPerRoom })),
  });
  if (error) return fromDb(error);

  const s = summarySchema.parse(data);
  revalidatePath('/owner/beds');
  return ok({ roomsAdded: s.rooms_added, bedsAdded: s.beds_added, roomsSkipped: s.rooms_skipped });
}
