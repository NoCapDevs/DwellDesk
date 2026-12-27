/**
 * `@pdf-lib/fontkit` needs a global `regeneratorRuntime` for Hindi and Marathi letters, from before
 * browsers and Node had generators, and doesn't bring it. This is the small part it uses.
 */
interface Context {
  prev: number;
  next: number | 'end';
  stop: () => void;
}
const runtime = {
  mark: <T>(f: T): T => f,
  wrap<V>(step: (c: Context) => V | undefined) {
    const c: Context = { prev: 0, next: 0, stop: () => void (c.next = 'end') };
    const it = {
      next(): IteratorResult<V, undefined> {
        if (c.next === 'end') return { done: true, value: undefined };
        const value = step(c);
        return (c.next as number | 'end') === 'end'
          ? { done: true, value: undefined }
          : { done: false, value: value as V };
      },
      [Symbol.iterator]: () => it,
    };
    return it;
  },
};
const all = globalThis as { regeneratorRuntime?: unknown };
all.regeneratorRuntime ??= runtime;
