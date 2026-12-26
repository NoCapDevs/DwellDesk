import { describe, expect, it, vi } from 'vitest';
import type { WaDb } from './db';
import { dispatchAlerts } from './dispatch';
import type { SendResult, WaSender } from './send';

const alert = (id: string) => ({
  id,
  attempt: 1,
  to: '919800000001',
  template: 'payment_approved',
  params: { pg: 'Sunrise', name: 'Asha Rao', room: '204', amount: 100_000 },
  ...{ about: 'x', pg_id: 'p', code: 'c0de' },
});

/** Hands out one batch per claim. */
function setup(batches: unknown[][], results: (SendResult | Error)[]) {
  const saved: Record<string, unknown>[] = [];
  const db = {
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn === 'wa_claim_alerts')
        return Promise.resolve({ data: batches.shift() ?? [], error: null });
      saved.push(args);
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as WaDb;
  const sendTemplate = vi.fn(() => {
    const r = results.shift()!;
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  });
  const sender = { name: 'log', send: vi.fn(), sendTemplate } as unknown as WaSender;
  return { deps: { db, sender, key: 'k' }, saved, sendTemplate };
}

describe('dispatchAlerts', () => {
  it('sends what is waiting and records each', async () => {
    const t = setup(
      [[alert('a'), alert('b')]],
      [
        { ok: true, id: 'w1' },
        { ok: false, id: null, error: '132001' },
      ],
    );
    expect(await dispatchAlerts(t.deps)).toBe(1);
    expect(t.sendTemplate.mock.calls[0]).toEqual(
      expect.arrayContaining([
        '919800000001',
        { template: 'payment_approved', values: ['Asha', '₹1,000', 'Sunrise'], buttons: ['c0de'] },
        'a',
      ]),
    );
    expect(t.saved).toMatchObject([
      { p_id: 'a', p_attempt: 1, p_result: 'sent', p_wa_message_id: 'w1' },
      { p_id: 'b', p_result: 'stuck', p_error: '132001' },
    ]);
  });
  it('tells an alert that never left from one that may have', async () => {
    const down = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    const t = setup([[alert('a'), alert('b')]], [down, new Error('timeout')]);
    expect(await dispatchAlerts(t.deps)).toBe(0);
    expect(t.saved).toMatchObject([
      { p_id: 'a', p_result: 'retry', p_error: 'network' },
      { p_id: 'b', p_result: 'unclear', p_error: 'unsure' },
    ]);
  });
  it('an alert that cannot be read is failed, not sent', async () => {
    const t = setup([[{ ...alert('a'), params: {} }]], []);
    expect(await dispatchAlerts(t.deps)).toBe(0);
    expect(t.sendTemplate).not.toHaveBeenCalled();
    expect(t.saved[0]).toMatchObject({ p_result: 'stuck', p_error: 'bad_params' });
  });
});
