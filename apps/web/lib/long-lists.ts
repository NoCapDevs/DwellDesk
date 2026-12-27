/**
 * Reading lists that can grow. Spec: docs/specs/2026-12-27-long-lists/spec.md
 *
 * Supabase sends at most 1,000 rows for one request and doesn't say when there are more. It also
 * refuses an address that is too long, and the ids of `.in()` go into the address.
 */
type Answer<T> = PromiseLike<{ data: T[] | null; error: unknown }>;
interface Query<T> {
  gt(column: 'id', value: string): Query<T>;
  order(column: 'id'): Answer<T>;
}

/**
 * Every row, in the order of `id`. It asks for the rows after the last one until none come, so it
 * doesn't rely on the limit being 1,000, and a row saved meanwhile can't make another one come
 * twice or go missing. `query` builds the request anew each time and must select `id`.
 */
export async function everyRow<T extends { id: string | null }>(
  query: () => Query<T>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const last = rows.at(-1)?.id;
    const { data, error } = await (last ? query().gt('id', last) : query()).order('id');
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
  }
}

const PART = 100;

/** The rows for many ids, asked for in groups of 100, each id once. */
export async function inParts<T>(
  ids: readonly string[],
  query: (part: string[]) => Answer<T>,
): Promise<T[]> {
  const wanted = [...new Set(ids)];
  const parts: Answer<T>[] = [];
  for (let i = 0; i < wanted.length; i += PART) parts.push(query(wanted.slice(i, i + PART)));
  return (await Promise.all(parts)).flatMap(({ data, error }) => {
    if (error) throw error;
    return data ?? [];
  });
}
