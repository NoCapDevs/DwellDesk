import { describe, expect, it, vi } from 'vitest';
import type { WaDb } from './db';
import type { HandleDeps, QueuedMessage } from './handle';
import { matchedAs } from './understand';

const known = {
  result: 'known',
  pg_name: 'Sunrise',
  role: 'owner',
  identity_id: 'i',
  property_id: 'p',
} as const;
const msg = (body: string | null, over: Partial<QueuedMessage> = {}): QueuedMessage => ({
  id: 'm1',
  attempt: 1,
  from: '919800000001',
  kind: 'text',
  body,
  outcome: known,
  ...over,
});
const people = {
  people: [
    { id: 'a', name: 'Rahul Verma', room: '204' },
    { id: 'b', name: 'Rahul Mehta', room: '311' },
  ],
  rooms: ['204', '311'],
  warden: null,
};
function setup(answer: unknown = { data: people, error: null }) {
  const rpc = vi.fn(() => Promise.resolve(answer));
  return { rpc, deps: { db: { rpc } as unknown as WaDb, key: 'k' } as HandleDeps };
}

describe('matchedAs', () => {
  it.each([
    ['baaki', 'rent_due'],
    ['verma', 'find_resident'],
    ['rahul', 'choice'],
    ['204 fixed', 'complaint_fixed'],
    ['rahul will pay today', ''],
    ['STOP', 'stop'],
  ])('%s → "%s"', async (body, expected) => {
    expect(await matchedAs(msg(body), setup().deps)).toBe(expected);
  });
  it('fetches names only when they are needed', async () => {
    const t = setup();
    await matchedAs(msg('rent due'), t.deps);
    await matchedAs(msg('menu:today', { kind: 'button' }), t.deps);
    expect(t.rpc).not.toHaveBeenCalled();
    expect(await matchedAs(msg('resident:a', { kind: 'button' }), t.deps)).toBe('find_resident');
    expect(t.rpc).toHaveBeenCalledExactlyOnceWith('wa_people', { p_key: 'k', p_message_id: 'm1' });
  });
  it('does not read strangers, linking codes or voice notes', async () => {
    const t = setup();
    expect(await matchedAs(msg('rahul', { outcome: { result: 'unknown' } }), t.deps)).toBe('');
    expect(await matchedAs(msg(null, { kind: 'other' }), t.deps)).toBe('');
    expect(t.rpc).not.toHaveBeenCalled();
  });
  it('a failure costs only the record', async () => {
    const failed = setup({ data: null, error: { code: '500' } });
    expect(await matchedAs(msg('rahul'), failed.deps)).toBe('');
    expect(await matchedAs(msg('rahul'), setup({ data: {}, error: null }).deps)).toBe('');
  });
});
