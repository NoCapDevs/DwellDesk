/** Property setup helpers: room-number ranges, bed labels, UPI IDs. Pure. */

export class RoomListError extends Error {
  override readonly name = 'RoomListError';
}

export const MAX_ROOMS_PER_BATCH = 200;
export const MAX_BEDS_PER_ROOM = 12;

const RANGE = /^([A-Za-z]*)(\d+)\s*-\s*([A-Za-z]*)(\d+)$/;
const SINGLE = /^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/;

/**
 * Parse "101-110", "G1-G5", "101, 102, 105" or a mix into room names, in order.
 * Keeps zero-padding ("001-010" → "001" … "010"). Rejects duplicates and huge batches.
 */
export function parseRoomList(input: string): string[] {
  const parts = input
    .split(/[,\n]/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) throw new RoomListError('Enter room numbers, like 101-110');

  const rooms: string[] = [];
  for (const part of parts) {
    const range = RANGE.exec(part);
    if (range) {
      const [, prefix = '', startText = '', endPrefix = '', endText = ''] = range;
      if (endPrefix !== '' && endPrefix.toUpperCase() !== prefix.toUpperCase()) {
        throw new RoomListError(`"${part}" mixes two different prefixes`);
      }
      const start = Number(startText);
      const end = Number(endText);
      if (end < start) throw new RoomListError(`"${part}" goes backwards`);
      if (end - start + 1 > MAX_ROOMS_PER_BATCH) {
        throw new RoomListError(`Add at most ${MAX_ROOMS_PER_BATCH} rooms at a time`);
      }
      const width = startText.length === endText.length ? startText.length : 0;
      for (let n = start; n <= end; n++) rooms.push(`${prefix}${String(n).padStart(width, '0')}`);
    } else if (SINGLE.test(part)) {
      rooms.push(part);
    } else {
      throw new RoomListError(`"${part}" isn't a room number`);
    }
    if (rooms.length > MAX_ROOMS_PER_BATCH) {
      throw new RoomListError(`Add at most ${MAX_ROOMS_PER_BATCH} rooms at a time`);
    }
  }

  const seen = new Set<string>();
  for (const r of rooms) {
    if (seen.has(r)) throw new RoomListError(`Room ${r} is listed twice`);
    seen.add(r);
  }
  return rooms;
}

/** Bed labels for a room: 3 → ["A", "B", "C"]. */
export function bedLabels(count: number): string[] {
  if (!Number.isInteger(count) || count < 1 || count > MAX_BEDS_PER_ROOM) {
    throw new RoomListError(`Beds per room must be 1 to ${MAX_BEDS_PER_ROOM}`);
  }
  return Array.from({ length: count }, (_, i) => String.fromCharCode(65 + i));
}

/** Same rule as the database check on property_settings.upi_id. */
const UPI_ID = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

export function isValidUpiId(value: string): boolean {
  return UPI_ID.test(value.trim());
}
