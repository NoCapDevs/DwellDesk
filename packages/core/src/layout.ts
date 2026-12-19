/**
 * Setup step 3 (roadmap 1.3): floors with N rooms of M beds each. Pure; mirrors
 * public.setup_layout, which numbers rooms G01… on the ground floor and 101… above.
 */

export const MAX_FLOORS = 10;
export const MAX_ROOMS_PER_FLOOR = 30;
export const MAX_SETUP_BEDS_PER_ROOM = 6;

export interface FloorPlan {
  rooms: number;
  beds: number;
}

/** "G" for the ground floor, then "1" … "9". */
export function floorKey(index: number): string {
  return index === 0 ? 'G' : String(index);
}

/** "Ground floor", "Floor 1" … */
export function floorTitle(index: number): string {
  return index === 0 ? 'Ground floor' : `Floor ${index}`;
}

/** Room number on a floor, 1-based: (0, 2) → "G02", (1, 12) → "112". */
export function roomNumber(floorIndex: number, room: number): string {
  return `${floorKey(floorIndex)}${String(room).padStart(2, '0')}`;
}

/** "Single" or "2-share". */
export function sharingLabel(beds: number): string {
  return beds === 1 ? 'Single' : `${beds}-share`;
}

export function layoutTotals(floors: readonly FloorPlan[]): { rooms: number; beds: number } {
  return floors.reduce((t, f) => ({ rooms: t.rooms + f.rooms, beds: t.beds + f.rooms * f.beds }), {
    rooms: 0,
    beds: 0,
  });
}

/** Room sizes in use, smallest first: each needs a standard rent. */
export function roomSizes(floors: readonly FloorPlan[]): number[] {
  return [...new Set(floors.map((f) => f.beds))].sort((a, b) => a - b);
}

/** Whether a plan is one setup_layout accepts. */
export function isValidLayout(floors: readonly FloorPlan[]): boolean {
  return (
    floors.length >= 1 &&
    floors.length <= MAX_FLOORS &&
    floors.every(
      (f) =>
        Number.isInteger(f.rooms) &&
        Number.isInteger(f.beds) &&
        f.rooms >= 1 &&
        f.rooms <= MAX_ROOMS_PER_FLOOR &&
        f.beds >= 1 &&
        f.beds <= MAX_SETUP_BEDS_PER_ROOM,
    )
  );
}

/**
 * Read a saved layout back into floors: rooms per floor and the most common room size
 * (a wizard layout has one size per floor). `floors` in order, each with its rooms' bed counts.
 */
export function planFromRooms(floors: readonly (readonly number[])[]): FloorPlan[] {
  return floors
    .filter((rooms) => rooms.length > 0)
    .map((rooms) => {
      const counts = new Map<number, number>();
      for (const b of rooms) counts.set(b, (counts.get(b) ?? 0) + 1);
      let beds = rooms[0]!;
      for (const [size, n] of counts) if (n > (counts.get(beds) ?? 0)) beds = size;
      return { rooms: rooms.length, beds };
    });
}
