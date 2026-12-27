import { describe, expect, it, vi } from 'vitest';
import { everyRow, inParts } from './long-lists';

interface Row {
  id: string;
}
const rows = (...ids: string[]): Row[] => ids.map((id) => ({ id }));

/** A server that sends at most `max` rows and doesn't say when there are more, as Supabase does. */
function server(table: Row[], max: number, afterEach?: () => void) {
  const asked: (string | null)[] = [];
  const query = (after: string | null = null) => ({
    gt: (_: 'id', value: string) => query(value),
    order: async () => {
      asked.push(after);
      const data = table
        .filter((r) => after === null || r.id > after)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, max);
      afterEach?.();
      return { data, error: null };
    },
  });
  return { query: () => query(), asked };
}

describe('everyRow', () => {
  it('reads past the limit: each row once, in order', async () => {
    const s = server(rows('g', 'b', 'e', 'a', 'd', 'c', 'f'), 3);
    expect(await everyRow(s.query)).toEqual(rows('a', 'b', 'c', 'd', 'e', 'f', 'g'));
    expect(s.asked).toEqual([null, 'c', 'f', 'g']);
  });

  it('also when the last page is exactly full', async () => {
    const s = server(rows('a', 'b', 'c', 'd', 'e', 'f'), 3);
    expect(await everyRow(s.query)).toHaveLength(6);
  });

  it('a row saved meanwhile moves no other', async () => {
    const table = rows('b', 'c', 'd', 'e', 'f', 'g');
    let reads = 0;
    // One before what was read, one after it.
    const s = server(table, 2, () => {
      if (++reads === 1) table.push(...rows('a', 'h'));
    });
    expect(await everyRow(s.query)).toEqual(rows('b', 'c', 'd', 'e', 'f', 'g', 'h'));
  });

  it('nothing there', async () => {
    expect(await everyRow(server([], 3).query)).toEqual([]);
  });

  it('gives an error, not half a list', async () => {
    const error = { code: '57014' };
    const page = vi
      .fn()
      .mockResolvedValueOnce({ data: rows('a'), error: null })
      .mockResolvedValue({ data: null, error });
    const query = { gt: () => query, order: page };
    await expect(everyRow(() => query)).rejects.toBe(error);
  });
});

describe('inParts', () => {
  it('asks in groups of 100, each id once', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);
    const asked: number[] = [];
    const out = await inParts([...ids, 'id-7'], async (part) => {
      asked.push(part.length);
      return { data: rows(...part), error: null };
    });
    expect(asked).toEqual([100, 100, 50]);
    expect(out.map((r) => r.id)).toEqual(ids);
  });

  it('asks nothing without ids', async () => {
    const query = vi.fn();
    expect(await inParts([], query)).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('gives an error, not half a list', async () => {
    const error = { code: '500' };
    const ids = Array.from({ length: 101 }, (_, i) => String(i));
    const query = async (part: string[]) =>
      part.length === 100 ? { data: rows(...part), error: null } : { data: null, error };
    await expect(inParts(ids, query)).rejects.toBe(error);
  });
});
