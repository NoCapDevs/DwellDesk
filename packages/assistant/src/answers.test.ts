import { localDate, type Paise } from '@dwelldesk/core';
import { describe, expect, it } from 'vitest';
import {
  answerText,
  planReply,
  shortNames,
  whatToType,
  type Answer,
  type Figures,
} from './answers';
import { matchText, type Match, type PgPeople, type Role } from './match';

const SITE = 'https://x.test';
const rs = (n: number) => (n * 100) as Paise;
const day = localDate;
const say = <I extends keyof Figures>(item: I, data: Figures[I], role: Role = 'owner') =>
  answerText({ item, pg: 'Sunrise', role, today: day('2026-12-26'), data } as Answer, SITE);

describe('today', () => {
  const none = { complaints: 0, old_complaints: 0 };
  it('owner', () => {
    expect(
      say('today', {
        ...{ beds: 42, filled: 38, complaints: 5, old_complaints: 2, collected: rs(312000) },
        ...{ late: 4, overdue: rs(38500), payments: 3, rates: 1, notices: 1, residents: 2 },
      }),
    ).toBe(`*Sunrise* · Today
Beds: 38 of 42 filled
Collected this month: ₹3,12,000
Late: 4 residents, ₹38,500

Needs you:
• 2 new residents to approve
• 1 rent to approve
• 3 payments to check
• 1 notice to confirm
• 2 complaints open over 2 days`);
  });
  it('warden: no amounts', () => {
    const text = say(
      'today',
      {
        ...{ beds: 42, filled: 38, complaints: 3, old_complaints: 1 },
        ...{ joining: 1, leaving: 2, cash_waiting: 1 },
      },
      'warden',
    );
    expect(text).toBe(`*Sunrise* · Today
Beds: 38 of 42 filled

Needs you:
• 3 open complaints, 1 over 2 days
• 1 joining this week
• 2 leaving this week
• 1 cash entry waiting for the owner`);
    expect(text).not.toContain('₹');
  });
  it('a quiet day', () => {
    expect(
      say('today', {
        ...{ beds: 2, filled: 2, ...none, collected: rs(0), late: 0, overdue: rs(0) },
        ...{ payments: 0, rates: 0, notices: 0, residents: 0 },
      }),
    ).toBe(`*Sunrise* · Today
Beds: 2 of 2 filled
Collected this month: ₹0

Nothing needs you now.`);
  });
});

describe('rent due', () => {
  const row = (name: string, room: string | null, due: number, oldest: string | null) => ({
    ...{ name, room, due: rs(due) },
    oldest_due: oldest ? day(oldest) : null,
  });
  const rows = [
    row('Rahul Verma', '204', 9500, '2026-12-14'),
    row('Karan Shah', '311', 9000, '2027-01-05'),
    row('Rahul Mehta', null, 800, '2026-12-25'),
    row('Asha', '101', 700, '2026-12-26'),
    row('Dev', '102', 600, null),
  ];
  const list = `1. Rahul V · 204 · ₹9,500 · 12 days late
2. Karan · 311 · ₹9,000 · due 5 Jan
3. Rahul M · moved out · ₹800 · 1 day late
4. Asha · 101 · ₹700 · due today
5. Dev · 102 · ₹600`;
  it('owner: with the total', () => {
    expect(say('rent_due', { count: 5, total: rs(20600), rows })).toBe(
      `*Sunrise* · Rent due\n₹20,600 from 5 residents\n${list}`,
    );
  });
  it('warden: the same list, no total', () => {
    expect(say('rent_due', { count: 5, rows }, 'warden')).toBe(`*Sunrise* · Rent due\n${list}`);
  });
  it('more than ten: says how many and links', () => {
    const ten = Array.from({ length: 10 }, (_, i) => row(`N${i}`, '1', 100, null));
    expect(say('rent_due', { count: 10, rows: ten }, 'warden')).not.toContain('more');
    expect(say('rent_due', { count: 24, rows: ten }, 'warden')).toMatch(
      /and 14 more: https:\/\/x\.test\/warden\/rent$/,
    );
    expect(say('rent_due', { count: 11, total: rs(1), rows: ten })).toMatch(
      /and 1 more: https:\/\/x\.test\/owner\/rent$/,
    );
  });
  it('nobody', () => {
    expect(say('rent_due', { count: 0, total: rs(0), rows: [] })).toBe(
      '*Sunrise* · Rent due\nNo rent is due.',
    );
  });
});

describe('empty beds', () => {
  it('by room', () => {
    expect(
      say('empty_beds', {
        ...{ total: 6, leaving: 2, rooms: 4 },
        rows: [
          { room: '204', beds: 1, held: 0 },
          { room: '311', beds: 3, held: 1 },
          { room: 'A-101', beds: 1, held: 1 },
        ],
      }),
    ).toBe(`*Sunrise* · 6 empty beds
204: 1 bed
311: 3 beds (joining link sent for 1)
A-101: 1 bed (joining link sent)
and 1 more room: https://x.test/owner/beds
Leaving soon: 2`);
  });
  it('one, and none', () => {
    const rows = [{ room: '1', beds: 1, held: 0 }];
    expect(say('empty_beds', { total: 1, leaving: 0, rooms: 1, rows })).toBe(
      '*Sunrise* · 1 empty bed\n1: 1 bed',
    );
    expect(say('empty_beds', { total: 0, leaving: 0, rooms: 0, rows: [] })).toBe(
      '*Sunrise* · No empty beds',
    );
  });
});

describe('find resident', () => {
  type Row = Figures['find_resident']['rows'][number];
  const row = (over: Partial<Row>): Row => ({
    ...{ name: 'Rahul Verma', room: '204', bed: 'B', status: 'staying', complaints: 0 },
    ...{ since: day('2026-08-01'), joining_on: null, leaving_on: null },
    ...{ due: null, oldest_due: null },
    ...over,
  });
  it('one resident: owner and warden both see the rent', () => {
    const rows = [
      row({
        ...{ status: 'leaving', leaving_on: day('2027-01-31'), complaints: 1 },
        ...{ due: rs(9500), oldest_due: day('2026-12-14') },
      }),
    ];
    for (const role of ['owner', 'warden'] as const)
      expect(say('find_resident', { rows }, role)).toBe(`*Sunrise* · Rahul, room 204, bed B
Staying since 1 Aug 2026
Leaving 31 Jan 2027
Rent due: ₹9,500, 12 days late
Open complaints: 1`);
  });
  it('joining, nothing due', () => {
    const rows = [row({ status: 'joining', since: null, joining_on: day('2027-01-02') })];
    expect(say('find_resident', { rows })).toBe(
      '*Sunrise* · Rahul, room 204, bed B\nJoining 2 Jan 2027\nNo rent due',
    );
  });
  it('a room', () => {
    const empty = { name: null, since: null };
    const rows = [
      row({ bed: 'A', due: rs(500), oldest_due: day('2026-12-25') }),
      row({ bed: 'B', name: 'Karan Shah', leaving_on: day('2026-12-30') }),
      row({ bed: 'C', ...empty, status: 'empty' }),
      row({ bed: 'D', ...empty, status: 'blocked' }),
      row({ bed: 'E', name: 'Dev', status: 'joining', joining_on: day('2027-01-02') }),
    ];
    expect(say('find_resident', { rows })).toBe(`*Sunrise* · Room 204
A: Rahul · owes ₹500, 1 day late
B: Karan · leaving 30 Dec
C: empty
D: not in use
E: Dev · joining 2 Jan`);
    expect(say('find_resident', { rows: [rows[2]!] })).toBe('*Sunrise* · Room 204\nC: empty');
    const twelve = Array.from({ length: 12 }, () => rows[2]!);
    expect(say('find_resident', { rows: twelve })).toMatch(/and 2 more: .*\/owner\/beds$/);
  });
  it('gone since', () => {
    expect(say('find_resident', { rows: [] })).toContain('may have moved out');
  });
});

describe('complaints', () => {
  it('oldest first', () => {
    expect(
      say('complaints', {
        count: 3,
        rows: [
          { room: '204', category: 'Water / plumbing', days: 5, fixing: false },
          { room: '311', category: 'Wi-Fi', days: 1, fixing: true },
          { room: null, category: 'Food', days: 0, fixing: false },
        ],
      }),
    ).toBe(`*Sunrise* · 3 open complaints
1. 204 · Water / plumbing · 5 days
2. 311 · Wi-Fi · 1 day · being fixed
3. moved out · Food · today`);
    expect(say('complaints', { count: 0, rows: [] })).toContain('No open complaints.');
  });
});

describe('cash with warden', () => {
  it('owner: the sum, for each warden', () => {
    const suresh = { name: 'Suresh Patil', count: 3, amount: rs(18500) };
    expect(say('cash_with_warden', { wardens: [suresh] })).toBe(
      '*Sunrise* · Cash with Suresh\n₹18,500 in 3 entries, waiting for your OK',
    );
    const ravi = { name: 'Ravi', count: 1, amount: rs(500) };
    expect(say('cash_with_warden', { wardens: [suresh, ravi] })).toBe(
      '*Sunrise* · Cash with wardens\nSuresh: ₹18,500 in 3 entries\nRavi: ₹500 in 1 entry\nWaiting for your OK',
    );
    expect(say('cash_with_warden', { wardens: [] })).toContain('No cash is waiting');
  });
  it('warden: own entries, no sum', () => {
    const rows = [
      { name: 'Rahul Verma', amount: rs(6000), paid_on: day('2026-12-20') },
      { name: 'Karan Shah', amount: rs(1500), paid_on: day('2026-12-21') },
    ];
    const text = say('cash_with_warden', { count: 2, rows }, 'warden');
    expect(text).toBe(`*Sunrise* · Your cash
Waiting for the owner’s OK:
1. Rahul · ₹6,000 · 20 Dec
2. Karan · ₹1,500 · 21 Dec`);
    expect(text).not.toContain('7,500');
    expect(say('cash_with_warden', { count: 0, rows: [] }, 'warden')).toContain(
      'Nothing is waiting',
    );
  });
});

it('short names', () => {
  expect(shortNames(['Rahul Verma', 'Rahul Mehta', 'Karan Shah', 'Rahul'])).toEqual([
    ...['Rahul V', 'Rahul M', 'Karan', 'Rahul'],
  ]);
  // The same person twice is not two people.
  expect(shortNames(['Rahul Verma', 'Rahul Verma'])).toEqual(['Rahul', 'Rahul']);
});

describe('replies when it is not one answer', () => {
  const PG: PgPeople = {
    people: [
      { id: 'r1', name: 'Rahul Verma', room: '204' },
      { id: 'r2', name: 'Rahul Mehta', room: '311' },
      { id: 'd', name: 'Deepa Nair', room: '102' },
      { id: 's1', name: 'Sana Ali', room: '105' },
      { id: 's2', name: 'Sana Roy', room: '105' },
      { id: 'k', name: 'Kiran Joshi', room: null },
    ],
    rooms: ['102', '105', '204', '311', 'Room 7'],
    warden: 'Suresh Patil',
  };
  const reply = (typed: string, role: Role = 'owner') =>
    planReply(matchText(typed, role, PG), { pg: 'Sunrise', role, site: SITE, people: PG });
  const text = (typed: string, role: Role = 'owner') => {
    const p = reply(typed, role);
    return p.kind === 'text' ? p.text : `(${p.item})`;
  };

  it('one clear meaning asks for the figures', () => {
    expect(reply('rent due')).toEqual({
      ...{ kind: 'answer', item: 'rent_due', tenancyId: null, room: null },
    });
    expect(reply('rahul 204')).toMatchObject({ item: 'find_resident', tenancyId: 'r1' });
    expect(reply('311')).toMatchObject({ item: 'find_resident', tenancyId: null, room: '311' });
  });
  it('two people', () => {
    expect(text('rahul')).toBe(`*Sunrise*
Did you mean:
• Rahul V · 204: type _rahul 204_
• Rahul M · 311: type _rahul 311_`);
  });
  it('one letter off', () => {
    expect(text('deepaa')).toBe('*Sunrise*\nDid you mean:\n• Deepa · 102: type _deepa 102_');
  });
  it('what we say to type gives that one thing', () => {
    for (const p of PG.people) {
      const o: Match = {
        item: 'find_resident',
        person: p,
        room: p.room,
        allowed: true,
        near: false,
      };
      expect(reply(whatToType(o, PG)), p.name).toMatchObject({ kind: 'answer', tenancyId: p.id });
    }
    for (const room of PG.rooms) {
      const o: Match = { item: 'find_resident', person: null, room, allowed: true, near: false };
      expect(reply(whatToType(o, PG)), room).toMatchObject({ kind: 'answer', room });
    }
    for (const item of [
      'today',
      'rent_due',
      'empty_beds',
      'complaints',
      'cash_with_warden',
    ] as const)
      expect(reply(whatToType({ item, allowed: true, near: false }, PG))).toMatchObject({ item });
  });
  it('help says only things that work', () => {
    for (const role of ['owner', 'warden'] as const) {
      const [, list] = /type: (.*), or a name/.exec(text('kya haal hai boss', role))!;
      for (const typed of list!.split(', ')) expect(reply(typed, role).kind, typed).toBe('answer');
    }
  });
  it('not for a warden, and not there yet', () => {
    expect(text('approvals', 'warden')).toBe('*Sunrise*\nOnly the owner can do this.');
    expect(text('approvals')).toContain(
      'Nothing was saved. For now, use the web: https://x.test/owner',
    );
    expect(text('rahul 204 cash 6000', 'warden')).toMatch(/Nothing was saved.*\/warden\/cash$/);
    expect(text('rahul cash 6000')).toMatch(/^\*Sunrise\*\nRecord cash is coming.*\/owner\/rent$/);
    expect(text('204 fixed')).toMatch(/\/owner\/complaints$/);
  });
  it('an answer or an action', () => {
    expect(text('cash', 'warden')).toBe(`*Sunrise*
Did you mean:
• Cash with warden: type _cash with warden_
• Record cash: on the web for now, https://x.test/warden/cash`);
  });
  it('a total is never offered to a warden', () => {
    for (const typed of ['total collection', 'total collection today', 'how much collected'])
      expect(text(typed, 'warden')).toContain('I didn’t get that');
  });
});
