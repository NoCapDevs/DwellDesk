import { describe, expect, it, vi } from 'vitest';
import type { WaDb } from './db';
import { dispatchAlerts, dispatchEmails, dispatchWarnings } from './dispatch';
import type { SendResult, WaSender } from './send';

const alert = (id: string) => ({
  id,
  attempt: 1,
  to: '919800000001',
  template: 'payment_approved',
  params: {
    ...{ pg: 'Sunrise', name: 'Asha Rao', room: '204', amount: 100_000 },
    ...{ kind: 'rent', month: '2026-12-01', date: '2026-12-05', total: 100_000 },
  },
  ...{ about: 'x', pg_id: 'p', code: 'c0de' },
});

/** Hands out one batch per claim. */
function setup(batches: (unknown[] | null)[], results: (SendResult | Error)[]) {
  const saved: Record<string, unknown>[] = [];
  const asked: unknown[] = [];
  const db = {
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn === 'wa_claim_alerts') {
        asked.push(args.p_limit);
        return Promise.resolve({ data: batches.length ? batches.shift() : [], error: null });
      }
      saved.push(args);
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as WaDb;
  const sendTemplate = vi.fn(() => {
    const r = results.shift()!;
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  });
  const sender = { name: 'log', send: vi.fn(), sendTemplate } as unknown as WaSender;
  return { deps: { db, sender, email: null, key: 'k' }, saved, asked, sendTemplate };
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
        {
          template: 'payment_approved',
          values: ['Asha', '₹1,000', 'December rent', 'Sunrise'],
          buttons: ['c0de'],
        },
        'a',
      ]),
    );
    expect(t.saved).toMatchObject([
      { p_id: 'a', p_attempt: 1, p_result: 'sent', p_wa_message_id: 'w1' },
      { p_id: 'b', p_result: 'stuck', p_error: '132001' },
    ]);
  });
  it('asks again when another worker is taking its share', async () => {
    const t = setup([null, [alert('a')]], [{ ok: true, id: 'w1' }]);
    expect(await dispatchAlerts(t.deps)).toBe(1);
  });
  it('goes on until nothing is left', async () => {
    const ok = () => ({ ok: true, id: 'w' }) as const;
    const t = setup([[alert('a')], [alert('b')]], [ok(), ok()]);
    expect(await dispatchAlerts(t.deps)).toBe(2);
    expect(t.asked).toEqual([40, 40, 40]);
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

describe('dispatchEmails', () => {
  const one = (id: string) => ({ id, to: 'a@test.in', pg: 'Sunrise', code: 'c0de' });
  it('emails what is marked, and records each', async () => {
    const calls: [string, Record<string, unknown>][] = [];
    const db = {
      rpc: (fn: string, args: Record<string, unknown>) => {
        calls.push([fn, args]);
        return Promise.resolve({
          // Taken by another worker at first.
          data: fn === 'wa_claim_emails' && calls.length > 1 ? [one('a'), one('b')] : null,
          error: null,
        });
      },
    } as unknown as WaDb;
    const send = vi.fn((_to: string, _subject: string, _text: string) =>
      Promise.resolve(send.mock.calls.length === 1 ? ('' as const) : ('email_failed' as const)),
    );
    await dispatchEmails({ db, key: 'k', email: { send }, site: 'https://x.in' });
    expect(send.mock.calls[0]).toEqual([
      'a@test.in',
      'Something needs you at Sunrise',
      expect.stringContaining('https://x.in/w/c0de'),
    ]);
    expect(
      calls.filter(([fn]) => fn === 'wa_email_result').map(([, a]) => [a.p_id, a.p_error]),
    ).toEqual([
      ['a', ''],
      ['b', 'email_failed'],
    ]);
  });
  it('asks for nothing without a mailbox', async () => {
    const rpc = vi.fn();
    await dispatchEmails({ db: { rpc } as unknown as WaDb, key: 'k', email: null, site: 'x' });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('dispatchWarnings', () => {
  const run = async (results: Record<string, '' | 'email_failed' | 'email_unsure'>) => {
    const names: string[] = [];
    const db = {
      rpc(fn: string) {
        names.push(fn);
        const w = { id: 'w', kind: 'failures', amount: 7, pg: null, others: 0 };
        const data = fn === 'wa_claim_warnings' ? [{ ...w, to: Object.keys(results) }] : null;
        return Promise.resolve({ data, error: null });
      },
    } as unknown as WaDb;
    const send = vi.fn((to: string) => Promise.resolve(results[to]!));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await dispatchWarnings({ db, email: { send }, key: 'k', site: 'x' });
    return { sent: send.mock.calls.length, marked: names.includes('wa_warning_sent') };
  };
  it('emails every founder, and is done once one may have gone', async () => {
    expect(await run({ a: '', b: 'email_failed' })).toEqual({ sent: 2, marked: true });
    expect(await run({ a: 'email_unsure' })).toEqual({ sent: 1, marked: true });
  });
  it('is tried again when none went, or there is nobody yet', async () => {
    expect(await run({ a: 'email_failed', b: 'email_failed' })).toEqual({ sent: 2, marked: false });
    expect(await run({})).toEqual({ sent: 0, marked: false });
  });
});
