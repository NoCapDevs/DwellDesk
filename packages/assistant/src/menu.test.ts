import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Match, Person } from './match';
import {
  choiceReply,
  cut,
  LIMITS,
  pgListReply,
  withMenu,
  type MenuContext,
  type PgChoice,
  type Reply,
} from './menu';

const PG_ID = '01a2b1d8-3c77-7e0b-a257-bfb21933aeca';
const c = (over: Partial<MenuContext> = {}): MenuContext => ({
  ...{ pg: 'Sunrise', pgId: PG_ID, role: 'owner', pgs: 1 },
  ...over,
});
const titles = (r: Reply) => (r.buttons ?? r.list?.rows ?? []).map((x) => x.title);
const find = (person: Person | null, room: string | null = person?.room ?? null): Match => ({
  ...{ item: 'find_resident', person, room, allowed: true, near: false },
});
const who = (name: string, room: string | null, id = name) => find({ id, name, room });

/** What Meta refuses. */
function expectWithinLimits(r: Reply) {
  const options = r.buttons ?? r.list?.rows ?? [];
  const max = r.buttons ? LIMITS.buttonTitle : LIMITS.rowTitle;
  expect(options.length).toBeGreaterThan(0);
  expect(options.length).toBeLessThanOrEqual(r.buttons ? LIMITS.buttons : LIMITS.rows);
  expect(r.text.length).toBeLessThanOrEqual(LIMITS.text);
  for (const o of options) {
    expect(o.title.trim()).toBe(o.title);
    expect(o.title.length).toBeGreaterThan(0);
    expect(o.title.length).toBeLessThanOrEqual(max);
    expect(o.id.length).toBeLessThanOrEqual(LIMITS.id);
    expect(o.id.trim()).toBe(o.id);
    const below = 'description' in o ? (o.description as string | undefined) : undefined;
    if (below !== undefined) {
      expect(below.length).toBeGreaterThan(0);
      expect(below.length).toBeLessThanOrEqual(LIMITS.rowDescription);
    }
  }
  expect(new Set(options.map((o) => o.id)).size).toBe(options.length);
  if (r.buttons) expect(new Set(titles(r).map((t) => t.toLowerCase())).size).toBe(options.length);
}

describe('menu', () => {
  const answers = ['Today', 'Rent due', 'Empty beds', 'Find resident', 'Complaints'];
  it('for each person', () => {
    expect(titles(withMenu('x', c()))).toEqual([...answers, 'Cash with warden']);
    expect(titles(withMenu('x', c({ role: 'warden' })))).toEqual([...answers, 'Your cash']);
    expect(titles(withMenu('x', c({ pgs: 2 })))).toEqual([
      ...answers,
      'Cash with warden',
      'Change PG',
    ]);
    expectWithinLimits(withMenu('x', c({ pgs: 2 })));
    // Three actions still to come (task 9), and WhatsApp allows ten lines.
    expect(titles(withMenu('x', c({ pgs: 2 }))).length + 3).toBeLessThanOrEqual(LIMITS.rows);
  });
  it('every line says which PG it is for', () => {
    for (const row of withMenu('x', c({ pgs: 2 })).list!.rows)
      expect(row.id.endsWith(`@${PG_ID}`)).toBe(true);
  });
  it('a long reply is sent whole, as text', () => {
    expect(withMenu('a'.repeat(1024), c()).list).toBeDefined();
    const long = withMenu('a'.repeat(1025), c());
    expect(long.list).toBeUndefined();
    expect(long.text).toBe(`${'a'.repeat(1025)}\n\nType _menu_ for more.`);
  });
});

describe('choices', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => who(`P${i} X`, String(i)));
  it('buttons up to three, then a list, then the first ten', () => {
    expect(choiceReply(many(3), c()).buttons).toHaveLength(3);
    expect(choiceReply(many(4), c()).list!.rows).toHaveLength(4);
    expect(choiceReply(many(10), c()).text).toBe('*Sunrise*\nWhich one?');
    const eleven = choiceReply(many(11), c());
    expect(eleven.list!.rows).toHaveLength(10);
    expect(eleven.text).toContain('type the full name');
  });
  it('a long name is cut, never the room', () => {
    const r = choiceReply([who('Venkatanarasimharajuvaripeta Rao', '204')], c());
    expect(r.list!.rows).toEqual([
      {
        ...{
          id: `resident:Venkatanarasimharajuvaripeta Rao@${PG_ID}`,
          title: 'Venkatanarasimhar… · 204',
        },
        description: 'Venkatanarasimharajuvaripeta · 204',
      },
    ]);
  });
  it('two people who would look the same: full names', () => {
    const r = choiceReply([who('Sana Ali', '105'), who('Sana Ansari', '105')], c());
    expect(titles(r)).toEqual(['Sana Ali · 105', 'Sana Ansari · 105']);
    const same = choiceReply([who('Sana Ali', '105', 'a'), who('Sana Ali', '105', 'b')], c());
    expect(same.buttons).toBeUndefined();
    expectWithinLimits(same);
  });
  it('a room', () => {
    expect(titles(choiceReply([find(null, '204'), find(null, 'Room 7')], c()))).toEqual([
      'Room 204',
      'Room 7',
    ]);
  });
  it('always within the limits, whatever the names', () => {
    const name = fc
      .string({ unit: 'grapheme', minLength: 1, maxLength: 120 })
      .filter((s) => s.trim() !== '');
    const room = fc
      .string({ unit: 'grapheme', minLength: 1, maxLength: 20 })
      .filter((s) => s.trim() !== '' && s.length <= 20)
      .map((s) => s.trim());
    fc.assert(
      fc.property(
        fc.array(fc.record({ name, room: fc.option(room) }), { minLength: 1, maxLength: 14 }),
        (people) => {
          expectWithinLimits(
            choiceReply(
              people.map((p, i) => who(p.name, p.room, `${PG_ID}${i}`)),
              c(),
            ),
          );
        },
      ),
    );
  });
});

describe('choosing a PG', () => {
  const pgs = (n: number): PgChoice[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `p${i}`,
      name: `PG ${i}`,
      area: 'Andheri',
      city: 'Mumbai',
    }));
  it('name, area and city', () => {
    expect(pgListReply(pgs(2), 1, '*PG 0*')).toEqual({
      text: '*PG 0*\nWhich PG?',
      list: {
        button: 'Choose PG',
        rows: [
          { id: 'pg:p0', title: 'PG 0', description: 'Andheri, Mumbai' },
          { id: 'pg:p1', title: 'PG 1', description: 'Andheri, Mumbai' },
        ],
      },
    });
  });
  it('every PG can be reached, however many', () => {
    for (const n of [1, 9, 10, 11, 18, 19, 20, 28, 29, 57]) {
      const seen: string[] = [];
      let page: number | null = 1;
      while (page !== null) {
        const r = pgListReply(pgs(n), page, 'x');
        expectWithinLimits(r);
        const next: string | undefined = r.list!.rows.find((x) => x.id.startsWith('pgs:'))?.id;
        seen.push(...r.list!.rows.map((x) => x.id).filter((id) => id !== next));
        page = next ? Number(next.slice(4)) : null;
      }
      expect(seen, String(n)).toEqual(pgs(n).map((p) => `pg:${p.id}`));
    }
    // A page that is gone since: the last one.
    expectWithinLimits(pgListReply(pgs(3), 9, 'x'));
  });
  it('long names that start the same can be told apart', () => {
    const [a, b] = ['Koramangala', 'Indiranagar'].map(
      (x) =>
        pgListReply(
          [
            {
              id: 'p',
              name: `Sunrise Luxury Residency for Women ${x}`,
              area: null,
              city: 'Bengaluru',
            },
          ],
          1,
          'x',
        ).list!.rows[0]!,
    );
    expect(a!.title).toBe('Sunrise Luxury Residenc…');
    expect(a!.description).not.toBe(b!.description);
  });
  it('always within the limits', () => {
    const text = (max: number) =>
      fc.string({ unit: 'grapheme', minLength: 1, maxLength: max }).filter((s) => s.trim() !== '');
    fc.assert(
      fc.property(text(120), fc.option(text(120)), text(80), (name, area, city) => {
        expectWithinLimits(pgListReply([{ id: 'p', name, area, city }], 1, 'x'));
      }),
    );
  });
});

it('cut never splits a letter', () => {
  expect(cut('कि'.repeat(20), 9)).toBe('किकिकिकि…');
  expect(cut('  a   b ', 5)).toBe('a b');
});
