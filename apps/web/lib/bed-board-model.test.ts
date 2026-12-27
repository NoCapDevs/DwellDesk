import { localDate } from '@dwelldesk/core';
import { describe, expect, it } from 'vitest';
import {
  countBoard,
  currentRent,
  filterBoard,
  placesOf,
  statusLabel,
  type BoardBed,
  type BoardFloor,
} from './bed-board-model';

const today = localDate('2027-01-15');

function bed(id: string, status: BoardBed['status'], extra: Partial<BoardBed> = {}): BoardBed {
  return {
    id,
    label: id,
    status,
    tenancyId: null,
    tenantName: null,
    joinDate: null,
    inBedSince: null,
    leavingOn: null,
    nextTenancyId: null,
    nextTenantName: null,
    joiningOn: null,
    ...extra,
  };
}

const floors: BoardFloor[] = [
  {
    id: 'f1',
    name: 'Floor 1',
    rooms: [
      {
        id: 'r1',
        name: '101',
        beds: [
          bed('A', 'vacant'),
          bed('B', 'occupied', { joinDate: localDate('2027-01-01') }),
          bed('C', 'on_notice', {
            joinDate: localDate('2026-06-01'),
            leavingOn: localDate('2027-02-05'),
          }),
        ],
      },
      {
        id: 'r2',
        name: '102',
        beds: [bed('D', 'reserved', { joiningOn: localDate('2027-01-20') }), bed('E', 'blocked')],
      },
    ],
  },
  {
    id: 'f2',
    name: 'Floor 2',
    rooms: [
      {
        id: 'r3',
        name: '201',
        beds: [bed('F', 'occupied', { joinDate: localDate('2026-12-16') })],
      },
    ],
  },
];

describe('countBoard', () => {
  it('counts each status; leaving beds are also occupied', () => {
    expect(countBoard(floors)).toEqual({
      total: 6,
      empty: 1,
      joining: 1,
      occupied: 3,
      leaving: 1,
      blocked: 1,
    });
  });
});

describe('placesOf', () => {
  const joiningOn = localDate('2027-01-20');
  const board = (...beds: BoardBed[]): BoardFloor[] => [
    { id: 'f', name: 'F', rooms: [{ id: 'r', name: '101', beds }] },
  ];

  it('names the bed someone is in, or the one they booked and when they join', () => {
    const places = placesOf(
      board(
        bed('A', 'on_notice', {
          tenancyId: 'asha',
          tenantName: 'Asha',
          nextTenancyId: 'ravi',
          nextTenantName: 'Ravi',
          joiningOn,
        }),
        bed('B', 'reserved', { nextTenancyId: 'neha', nextTenantName: 'Neha', joiningOn }),
        bed('C', 'vacant'),
      ),
    );
    expect(Object.fromEntries(places)).toEqual({
      asha: { name: 'Asha', place: 'Room 101 · A' },
      ravi: { name: 'Ravi', place: 'Room 101 · A, joining 20 Jan' },
      neha: { name: 'Neha', place: 'Room 101 · B, joining 20 Jan' },
    });
  });

  it('who is changing rooms is still in the old one', () => {
    const old = bed('A', 'on_notice', { tenancyId: 'asha', tenantName: 'Asha' });
    const next = { nextTenancyId: 'asha', nextTenantName: 'Asha', joiningOn };
    for (const floors of [
      board(old, bed('B', 'reserved', next)),
      board(bed('0', 'reserved', next), old),
    ])
      expect(placesOf(floors).get('asha')?.place).toBe('Room 101 · A');
  });
});

describe('filterBoard', () => {
  const ids = (f: BoardFloor[]) =>
    f.flatMap((x) => x.rooms.flatMap((r) => r.beds.map((b) => b.id)));

  it('all keeps everything', () => {
    expect(ids(filterBoard(floors, 'all', today))).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });
  it('empty, leaving', () => {
    expect(ids(filterBoard(floors, 'empty', today))).toEqual(['A']);
    expect(ids(filterBoard(floors, 'leaving', today))).toEqual(['C']);
  });
  it('maintenance = blocked beds', () => {
    expect(ids(filterBoard(floors, 'maintenance', today))).toEqual(['E']);
  });
  it('new = staying and joined in the last 30 days (inclusive), dropping empty rooms and floors', () => {
    const result = filterBoard(floors, 'new', today);
    expect(ids(result)).toEqual(['B', 'F']);
    expect(result.map((f) => f.rooms.map((r) => r.name))).toEqual([['101'], ['201']]);
    // F joined exactly 30 days ago; one more day and it drops out.
    expect(ids(filterBoard(floors, 'new', localDate('2027-01-16')))).toEqual(['B']);
  });
});

describe('rent due filter', () => {
  it('shows beds whose tenant owes money', () => {
    const withTenancy: BoardFloor[] = [
      {
        id: 'f',
        name: 'F',
        rooms: [
          {
            id: 'r',
            name: '1',
            beds: [
              bed('X', 'occupied', { tenancyId: 't1' }),
              bed('Y', 'occupied', { tenancyId: 't2' }),
            ],
          },
        ],
      },
    ];
    const r = filterBoard(withTenancy, 'due', today, new Set(['t2']));
    expect(r[0]!.rooms[0]!.beds.map((b) => b.id)).toEqual(['Y']);
    expect(filterBoard(withTenancy, 'due', today)).toEqual([]);
  });
});

describe('statusLabel', () => {
  it('uses plain words and dates', () => {
    expect(statusLabel(bed('x', 'vacant')).text).toBe('Empty');
    expect(statusLabel(bed('x', 'reserved', { joiningOn: localDate('2027-01-20') })).text).toBe(
      'Joining 20 Jan',
    );
    expect(statusLabel(bed('x', 'on_notice', { leavingOn: localDate('2027-02-05') })).text).toBe(
      'Leaving 5 Feb',
    );
    expect(statusLabel(bed('x', 'occupied')).tone).toBe('good');
    expect(statusLabel(bed('x', 'blocked')).text).toBe('Blocked');
  });
});

describe('currentRent', () => {
  const terms = [
    { effective_from: '2027-02-01', monthly_rent: 950000, add_ons: [] },
    {
      effective_from: '2026-06-01',
      monthly_rent: 900000,
      add_ons: [{ code: 'food', label: 'Food', monthly_amount: 300000 }, { bad: 1 }],
    },
  ];
  it('picks the rent in force today and shows the next change', () => {
    expect(currentRent(terms, today)).toEqual({
      monthlyRent: 900000,
      addOns: [{ code: 'food', label: 'Food', monthlyAmount: 300000 }],
      next: { from: '2027-02-01', monthlyRent: 950000 },
    });
  });
  it('before joining shows the first rent; after the change, the new one', () => {
    expect(currentRent(terms, localDate('2026-01-01'))?.monthlyRent).toBe(900000);
    expect(currentRent(terms, localDate('2027-03-01'))).toMatchObject({
      monthlyRent: 950000,
      next: null,
    });
    expect(currentRent([], today)).toBeNull();
  });
});
