import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  floorKey,
  floorTitle,
  isValidLayout,
  layoutTotals,
  planFromRooms,
  roomNumber,
  roomSizes,
  sharingLabel,
} from './layout';

describe('room numbers', () => {
  it('number the ground floor G01… and upper floors 101…', () => {
    expect(roomNumber(0, 1)).toBe('G01');
    expect(roomNumber(1, 12)).toBe('112');
    expect(roomNumber(9, 30)).toBe('930');
    expect(floorKey(0)).toBe('G');
    expect(floorTitle(0)).toBe('Ground floor');
    expect(floorTitle(2)).toBe('Floor 2');
  });

  it('are unique within a PG', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 30 }), { minLength: 1, maxLength: 10 }),
        (rooms) => {
          const all = rooms.flatMap((n, f) =>
            Array.from({ length: n }, (_, r) => roomNumber(f, r + 1)),
          );
          expect(new Set(all).size).toBe(all.length);
        },
      ),
    );
  });
});

describe('layout', () => {
  const plan = [
    { rooms: 3, beds: 3 },
    { rooms: 5, beds: 2 },
    { rooms: 5, beds: 2 },
  ];

  it('counts rooms and beds', () => {
    expect(layoutTotals(plan)).toEqual({ rooms: 13, beds: 29 });
    expect(layoutTotals([])).toEqual({ rooms: 0, beds: 0 });
  });

  it('lists room sizes once, smallest first', () => {
    expect(roomSizes(plan)).toEqual([2, 3]);
    expect(sharingLabel(1)).toBe('Single');
    expect(sharingLabel(3)).toBe('3-share');
  });

  it('checks limits', () => {
    expect(isValidLayout(plan)).toBe(true);
    expect(isValidLayout([])).toBe(false);
    expect(isValidLayout([{ rooms: 31, beds: 2 }])).toBe(false);
    expect(isValidLayout([{ rooms: 1, beds: 7 }])).toBe(false);
    expect(isValidLayout([{ rooms: 1.5, beds: 2 }])).toBe(false);
    expect(isValidLayout(Array.from({ length: 11 }, () => ({ rooms: 1, beds: 1 })))).toBe(false);
  });

  it('reads a saved layout back', () => {
    expect(planFromRooms([[3, 3, 3], [], [2, 2, 1, 2]])).toEqual([
      { rooms: 3, beds: 3 },
      { rooms: 4, beds: 2 },
    ]);
  });
});
