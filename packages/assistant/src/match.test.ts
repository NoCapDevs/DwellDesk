import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { matchButton, matchText, needsPeople, NOBODY } from './match';
import { menuButton, pgButton, residentButton, roomButton } from './menu';
import type { Match, PgPeople, Role } from './match';
import { MENU_ITEMS, WORDS } from './words';

const person = (id: string, name: string, room: string | null) => ({ id, name, room });
const PG: PgPeople = {
  people: [
    person('r1', 'Rahul Verma', '204'),
    person('r2', 'Rahul Mehta', '311'),
    person('k', 'Karan Shah', '204'),
    person('a', 'Anita D’Souza', 'A-101'),
    person('p', 'Priyanka K', null),
    person('m', 'Mark Lobo', '500'),
  ],
  rooms: ['204', '311', '500', '999', 'A-101', 'Room 7', '1-01'],
  warden: 'Suresh Patil',
};

const label = (m: Match): string => {
  const near = m.near ? '~' : '';
  const no = m.allowed ? '' : '!';
  const who = 'person' in m ? (m.person?.id ?? '-') : '';
  const amount = 'amount' in m ? (m.amount === null ? '?' : String(m.amount / 100)) : '';
  switch (m.item) {
    case 'find_resident':
      return `${near}${no}find ${m.person ? who : m.room}`;
    case 'record_cash':
      return `${near}${no}record ${amount} ${who}`;
    case 'complaint_fixed':
      return `${near}${no}fixed ${m.room ?? '-'}`;
    default:
      return `${near}${no}${m.item}`;
  }
};
/** "a | b" for a choice, "a ?" for "did you mean", "none" when not understood. */
const read = (text: string, role: Role = 'owner', pg = PG): string => {
  const u = matchText(text, role, pg);
  if (u.kind === 'none') return 'none';
  if (u.kind === 'match') return label(u.match);
  if (u.kind !== 'choice') return u.kind;
  return u.options.map(label).join(' | ') + (u.options.length === 1 ? ' ?' : '');
};
const table = (rows: [string, string][]) =>
  it.each(rows)('%s → %s', (text, expected) => expect(read(text)).toBe(expected));

describe('menu words', () => {
  table([
    ['hi', 'today'],
    ['Good morning sir', 'today'],
    ['aaj', 'today'],
    ['rent due', 'rent_due'],
    ['sir rent due list bhejo', 'rent_due'],
    ['Hi, rent due?', 'rent_due'],
    ['BAAKI!!', 'rent_due'],
    ['kisne nahi diya', 'rent_due'],
    ['*pending*', 'rent_due'],
    ['kitna baaki hai', 'rent_due'],
    ['kitne bed khaali hai', 'empty_beds'],
    ['खाली', 'empty_beds'],
    ['pending complaints', 'complaints'],
    ['shikayat 😡', 'complaints'],
    ['pending approvals', 'approvals'],
    ['cash kitna', 'cash_with_warden'],
    ['cash with suresh', 'cash_with_warden'],
    ['suresh ke paas kitna cash hai', 'cash_with_warden'],
    ['mere paas kitna cash hai', 'cash_with_warden'],
  ]);
  it.each(
    (['today', 'rent_due', 'empty_beds', 'complaints', 'approvals'] as const).flatMap((item) =>
      WORDS[item].map((w) => [w, item] as const),
    ),
  )('%s → %s', (word, item) => expect(read(word)).toBe(item));
});

describe('every word must be explained', () => {
  table([
    ['rahul will pay today', 'none'],
    ['204 not fixed', 'none'],
    ['204 theek nahi hua', 'none'],
    ['yes', 'none'],
    ['haan', 'none'],
    ['ok', 'none'],
    ['theek hai', 'none'],
    ['204 theek hai', 'none'],
    ['sir please', 'none'],
    ['', 'none'],
    ['🙏', 'none'],
    ['suresh', 'none'],
    ['with rahul', 'none'],
    ['6000', 'none'],
    ['rahul 6000', 'none'],
    ['hi '.repeat(20), 'none'],
  ]);
});

describe('two things fit', () => {
  table([
    ['cash', 'cash_with_warden | record ? -'],
    ['rahul rent due', 'rent_due | find r1 | find r2'],
    ['karan rent due', 'rent_due | find k'],
    ['rahul', 'find r1 | find r2'],
    ['approve karan', 'approvals | find k'],
    ['cash pending', 'rent_due | cash_with_warden | record ? -'],
    ['karan 311', 'find k | find 311'],
  ]);
});

describe('spelling', () => {
  table([
    ['complant', '~complaints'],
    ['compalint', '~complaints'],
    ['vacantt', '~empty_beds'],
    ['pendimg', '~rent_due'],
    ['bakki', '~rent_due'],
    ['mixed', 'none'],
    ['anitta', '~find a ?'],
    ['karen', '~find k ?'],
    ['taran', 'none'], // the first letter must be right
    ['cassh', 'none'],
    ['karan', 'find k'],
  ]);
  it('never acts on a corrected name: Deepak is not Deepa', () => {
    const pg = { ...PG, people: [person('d', 'Deepa Nair', '204')] };
    expect(read('deepak', 'owner', pg)).toBe('~find d ?');
    expect(read('cash 6000 deepak', 'owner', pg)).toBe('~record 6000 d ?');
    const both = { ...pg, people: [...pg.people, person('dk', 'Deepak Rao', '311')] };
    expect(read('cash 6000 deepak', 'owner', both)).toBe('record 6000 dk');
  });
  it('offers both when a near name fits two people', () => {
    const pg = { ...PG, people: [person('x', 'Anita', '1'), person('y', 'Amita', '2')] };
    expect(read('arita', 'owner', pg)).toBe('~find x | ~find y');
    expect(read('anita', 'owner', pg)).toBe('find x');
  });
});

describe('cash', () => {
  table([
    ['cash 6000 karan', 'record 6000 k'],
    ['cash 6,000 karan', 'record 6000 k'],
    ['cash ₹6000 karan', 'record 6000 k'],
    ['cash rs 6000 karan', 'record 6000 k'],
    ['cash Rs.6000/- karan', 'record 6000 k'],
    ['cash 6000 rs karan', 'record 6000 k'],
    ['cash 6k karan', 'record 6000 k'],
    ['cash 1.5k karan', 'record 1500 k'],
    ['cash 1,00,000 karan', 'record 100000 k'],
    ['cash ६००० karan', 'record 6000 k'],
    ['cash 6000.00 karan', 'record 6000 k'],
    ['karan cash 6k', 'record 6000 k'],
    ['cash rahul 204 6000', 'record 6000 r1'],
    ['received 6000 cash from karan', 'record 6000 k'],
    ['karan ne 6000 cash diya', 'record 6000 k'],
    ['cash 6000 rahul', 'record 6000 r1 | record 6000 r2'],
    ['cash 6000 a-101', 'record 6000 a'],
    ['cash 6000 204', 'record 6000 r1 | record 6000 k'],
    ['cash 6000 999', 'record 6000 -'],
    ['cash 6000', 'record 6000 -'],
    ['cash 6000 mark', 'record 6000 m'],
    ['cash 500 204', 'record ? -'],
    ['cash 750 204 karan', 'record 750 k'],
    ['cash 204 karan', 'record ? k'],
    ['cash ₹204 karan', 'record 204 k'],
    ['cash 204 rs karan', 'record 204 k'],
    ['cash karan', 'record ? k'],
    ['cash 6000 311 karan', 'record 6000 -'],
    ['cash 204,311 karan', 'none'],
    ['cash 6000 7000 karan', 'none'],
    ['cash 6000-7000 karan', 'none'],
    ['cash -6000 karan', 'none'],
    ['cash 6000.50 karan', 'none'],
    ['cash 6000+500 karan', 'none'],
    ['cash 0 karan', 'none'],
    ['cash 0600 karan', 'none'],
    ['cash 1.2345k karan', 'none'],
    ['cash 9876543210 karan', 'none'],
    ['cash 10/12 karan', 'none'],
    ['cash 6000 karan?', 'none'],
    ['karan ko 6000 cash diya', 'none'],
    ['give 6000 cash karan', 'none'],
    ['cash not received 6000 karan', 'none'],
    ['cash 6000 karan rent due', 'none'],
    ['cash karan room 333', 'none'],
    ['cash 6000 suresh', 'none'],
    ['cash with karan', 'none'],
    ['upi 6000 karan', 'none'],
    ['rs', 'none'],
  ]);
});

describe('names and rooms', () => {
  table([
    ['karan', 'find k'],
    ['Karan Shah', 'find k'],
    ['shah karan', 'find k'],
    ["karan's details", '~find k ?'],
    ['dsouza', 'find a'],
    ['priyanka', 'find p'],
    ['k', 'none'],
    ['priyanka k', 'find p'],
    ['rahul verma', 'find r1'],
    ['rahul 311', 'find r2'],
    ['karan mehta', 'none'],
    ['204', 'find 204'],
    ['room no. 204', 'find 204'],
    ['room204', 'find 204'],
    ['A-101', 'find A-101'],
    ['a101', 'find A-101'],
    ['room a 101', 'find A-101'],
    ['1-01', 'find 1-01'],
    ['7', 'find Room 7'],
    ['room 7', 'find Room 7'],
    ['205', 'none'],
    ['20 4', 'none'],
    ['deepak', 'none'],
  ]);
  it('a resident who shares the warden’s name is still found', () => {
    const pg = { ...PG, people: [person('s', 'Suresh Rao', '204')] };
    expect(read('suresh', 'owner', pg)).toBe('find s');
    expect(read('cash with suresh', 'owner', pg)).toBe('cash_with_warden');
    expect(read('cash 6000 suresh', 'owner', pg)).toBe('record 6000 s');
  });
});

describe('complaint fixed', () => {
  table([
    ['204 fixed', 'fixed 204'],
    ['204 theek', 'fixed 204'],
    ['204 theek ho gaya', 'fixed 204'],
    ['room 204 complaint fixed ✅', 'fixed 204'],
    ['complaint fixed', 'fixed -'],
    ['fixed', 'none'],
    ['theek', 'none'],
    ['204 fixed?', 'none'],
    ['204 fixed ❌', 'none'],
    ['204 theek karo', 'none'],
    ['204 kya theek hua', 'none'],
    ['204 311 fixed', 'none'],
    ['205 fixed', 'none'],
    ['karan fixed', 'none'],
    ['204 empty fixed', 'none'],
    ['204 fixed cash', 'none'],
  ]);
});

describe('owner or warden', () => {
  it('marks approvals as not allowed for a warden', () => {
    expect(read('approve', 'warden')).toBe('!approvals');
    expect(read('approve')).toBe('approvals');
  });
  it('allows a warden everything else', () => {
    for (const text of ['hi', 'baaki', 'khaali', '204', 'complaint', 'cash kitna', '204 fixed'])
      expect(read(text, 'warden')).not.toContain('!');
  });
});

describe('buttons', () => {
  const tap = (id: string, role: Role = 'owner') => {
    const u = matchButton(id, role, PG);
    return u.kind === 'match' ? label(u.match) : u.kind;
  };
  it('runs what the button says', () => {
    expect(MENU_ITEMS.map((i) => tap(menuButton(i, 'x')))).toEqual([
      'today',
      'rent_due',
      'empty_beds',
      'ask_who', // needs a name first
      'complaints',
      'cash_with_warden',
      'record ? -',
      'approvals',
      'fixed -',
    ]);
    expect(tap(residentButton('k', 'x'))).toBe('find k');
    expect(PG.rooms.map((r) => tap(roomButton(r, 'x')))).toEqual(PG.rooms.map((r) => `find ${r}`));
    expect(tap(menuButton('change_pg', 'x'))).toBe('change_pg');
    expect(matchButton('pgs:3', 'owner', PG)).toEqual({ kind: 'change_pg', page: 3 });
    expect(tap(pgButton('x'))).toBe('changed');
    expect(tap(menuButton('approvals', 'x'), 'warden')).toBe('!approvals');
  });
  it('ignores anything else, and people who are not at this PG', () => {
    for (const id of ['menu:nope@x', 'menu:today', 'approve:1@x', '', 'pgs:0', 'pgs:x', 'pg:'])
      expect(tap(id), id).toBe('none');
    expect(tap(residentButton('gone', 'x'))).toBe('gone');
    expect(tap(roomButton('000', 'x'))).toBe('gone');
  });
});

it('menu and change pg, only as the whole message', () => {
  const kind = (s: string) => matchText(s, 'owner', PG).kind;
  expect(['Menu', ' help!', 'menu.'].map(kind)).toEqual(['menu', 'menu', 'menu']);
  expect(['Change PG', 'pg badlo'].map(kind)).toEqual(['change_pg', 'change_pg']);
  expect(['help rahul', 'change pg to powai', 'rahul ka pg badlo'].map(kind)).toEqual([
    ...['none', 'none', 'none'],
  ]);
  expect(needsPeople('change pg')).toBe(false);
});

describe('needsPeople', () => {
  it('is false for listed words only', () => {
    expect(needsPeople('sir rent due list bhejo')).toBe(false);
    expect(needsPeople('rahul')).toBe(true);
    expect(needsPeople('cash 6000')).toBe(true);
  });
  it('listed words mean the same with and without the names', () => {
    for (const words of Object.values(WORDS))
      for (const w of words)
        if (w !== 'mark')
          expect(read(w, 'owner', NOBODY)).toBe(read(w, 'owner', { ...PG, warden: null }));
  });
});

describe('any message', () => {
  const vocabulary = fc.constantFrom(
    ...Object.values(WORDS).flat(),
    ...['rahul', 'karan', 'suresh', '204', '311', 'A-101', '6000', '6k', '₹750', '?'],
  );
  const phrase = fc.array(vocabulary, { maxLength: 8 });

  it('never crashes', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (s) => void read(s)));
    fc.assert(fc.property(phrase, (w) => void read(w.join(' '))));
  });
  it('never matches with an unexplained word in it', () => {
    fc.assert(
      fc.property(
        phrase,
        fc.nat(8),
        fc.constantFrom('nahi', 'not', 'kal', 'will', 'zzqxv'),
        (w, at, odd) => {
          // Not where it completes a listed phrase, such as "not" + "paid".
          const text = [...w.slice(0, at), 'zzqxv', odd, 'zzqxv', ...w.slice(at)].join(' ');
          expect(read(text)).toBe('none');
        },
      ),
    );
  });
  it('never changes an amount, in any way of writing it', () => {
    const amount = fc
      .integer({ min: 1, max: 1_00_00_000 })
      .filter((n) => !PG.rooms.includes(String(n)) && n !== 7);
    fc.assert(
      fc.property(amount, (n) => {
        for (const t of [n, `₹${n}`, `${n}/-`, n.toLocaleString('en-IN')])
          expect(read(`cash ${t} karan`)).toBe(`record ${n} k`);
      }),
    );
  });
  it('never corrects a room number', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 99_999 }), (n) => {
        const known = PG.rooms.includes(String(n)) || n === 7;
        expect(read(`${n} fixed`)).toBe(known ? `fixed ${n === 7 ? 'Room 7' : n}` : 'none');
      }),
    );
  });
  it('gives up on a message with too many readings, instead of picking one', () => {
    const people = Array.from({ length: 3 }, (_, i) =>
      person(String(i), 'Aaaaab Aaaaac Aaaaad Aaaaae', '1'),
    );
    expect(read(Array(12).fill('aaaaa').join(' '), 'owner', { ...PG, people })).toBe('none');
  });
});
