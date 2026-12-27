import { describe, expect, it } from 'vitest';
import { placesOf } from './places';

const row = (tenancy_id: string, room: string, bed: string, joining_on: string | null = null) => ({
  tenancy_id,
  name: tenancy_id,
  room,
  bed,
  joining_on,
});

describe('where someone lives', () => {
  it('the bed they are in, or the one they booked, also when two booked the same bed', () => {
    const places = placesOf([
      row('Asha', '101', 'A'),
      row('Neha', '101', 'A', '2027-02-10'),
      row('Ravi', '101', 'A', '2027-01-20'),
    ]);
    expect(Object.fromEntries(places)).toEqual({
      Asha: { name: 'Asha', place: 'Room 101 · A' },
      Ravi: { name: 'Ravi', place: 'Room 101 · A, joining 20 Jan' },
      Neha: { name: 'Neha', place: 'Room 101 · A, joining 10 Feb' },
    });
  });

  it('who is changing rooms is still in the old one', () => {
    const [now, next] = [row('Asha', '101', 'A'), row('Asha', '102', 'B', '2027-01-20')];
    for (const rows of [
      [now, next],
      [next, now],
    ])
      expect(placesOf(rows).get('Asha')?.place).toBe('Room 101 · A');
  });
});
