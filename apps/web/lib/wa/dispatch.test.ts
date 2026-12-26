import { describe, expect, it, vi } from 'vitest';
import type { WaDb } from './db';
import { dispatchAlerts } from './dispatch';
import type { SendResult, WaSender } from './send';

const alert = (id: string) => ({
  id,
  to: '919800000001',
  template: 'dd_payment_waiting',
  params: { pg: 'Sunrise', name: 'Asha', amount: 100_000 },
});

/** Hands out one batch per claim; answers `queued` when a retry is asked for. */
function setup(batches: unknown[][], results: (SendResult | Error)[]) {
  const saved: Record<string, unknown>[] = [];
  const db = {
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn === 'wa_claim_alerts')
        return Promise.resolve({ data: batches.shift() ?? [], error: null });
      saved.push(args);
      return Promise.resolve({
        data: args.p_sent ? 'sent' : args.p_retry ? 'queued' : 'failed',
        error: null,
      });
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
      expect.arrayContaining(['919800000001', 'dd_payment_waiting', ['Sunrise', '₹1,000', 'Asha']]),
    );
    expect(t.saved).toMatchObject([
      { p_id: 'a', p_sent: true, p_wa_message_id: 'w1' },
      { p_id: 'b', p_sent: false, p_error: '132001', p_retry: false },
    ]);
  });
  it('asks for another try only when the alert never left', async () => {
    const down = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    const t = setup([[alert('a'), alert('b')]], [down, new Error('timeout')]);
    expect(await dispatchAlerts(t.deps)).toBe(0);
    expect(t.saved).toMatchObject([
      { p_id: 'a', p_error: 'network', p_retry: true },
      { p_id: 'b', p_error: 'unsure', p_retry: false },
    ]);
  });
  it('an alert that cannot be read is failed, not sent', async () => {
    const t = setup([[{ ...alert('a'), params: {} }]], []);
    expect(await dispatchAlerts(t.deps)).toBe(0);
    expect(t.sendTemplate).not.toHaveBeenCalled();
    expect(t.saved[0]).toMatchObject({ p_error: 'bad_params', p_retry: false });
  });
});
