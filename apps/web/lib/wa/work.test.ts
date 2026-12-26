import { describe, expect, it, vi } from 'vitest';
import type { WaDb } from './db';
import type { WaSender } from './send';
import { answerMessages, doWork } from './work';

const item = (id: string, from: string) => ({
  id,
  attempt: 1,
  from,
  kind: 'link',
  body: null,
  outcome: {
    result: 'linked',
    pg_name: 'Sunrise',
    role: 'owner',
    property_id: 'p',
    pgs: 1,
    messages: true,
  },
});

function setup(batches: unknown[][], failFor?: string, alerts: unknown[][] = []) {
  const done: Record<string, unknown>[] = [];
  const names: string[] = [];
  const db = {
    rpc(fn: string, args: Record<string, unknown>) {
      names.push(fn);
      if (fn === 'wa_claim_inbound')
        return Promise.resolve({ data: batches.shift() ?? [], error: null });
      if (fn === 'wa_claim_alerts')
        return Promise.resolve({ data: alerts.shift() ?? [], error: null });
      if (fn === 'wa_reserve_reply' && args.p_message_id === failFor)
        return Promise.reject(new Error('boom'));
      if (fn === 'wa_reserve_reply')
        return Promise.resolve({ data: { ok: true, id: 'r' }, error: null });
      if (fn === 'wa_inbound_done') done.push(args);
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as WaDb;
  const send = vi.fn(() => Promise.resolve({ ok: true, id: null }));
  const sender = { name: 'log', send, sendTemplate: vi.fn() } as unknown as WaSender;
  return { deps: { db, sender, email: null, key: 'k', site: 'x' }, done, send, names };
}

describe('answerMessages', () => {
  it('keeps claiming until the queue is empty', async () => {
    const t = setup([[item('a1', '1'), item('b1', '2')], [item('a2', '1')]]);
    await answerMessages(t.deps);
    expect(t.done.map((d) => [d.p_id, d.p_attempt, d.p_ok])).toEqual([
      ['a1', 1, true],
      ['b1', 1, true],
      ['a2', 1, true],
    ]);
    // A rent day's messages are not its job.
    expect(t.names).not.toContain('wa_claim_alerts');
  });
  it('one message failing does not stop the others', async () => {
    const t = setup([[item('a1', '1'), item('b1', '2')]], 'a1');
    await answerMessages(t.deps);
    expect(t.send).toHaveBeenCalledTimes(1);
    expect(t.done).toContainEqual(
      expect.objectContaining({ p_id: 'a1', p_ok: false, p_retry: true }),
    );
    expect(t.done).toContainEqual(expect.objectContaining({ p_id: 'b1', p_ok: true }));
  });
  it('starts nothing new once time is up', async () => {
    const t = setup([[item('a1', '1')], [item('a2', '1')]]);
    let time = 0;
    await answerMessages(t.deps, () => (time += 20_000));
    expect(t.done).toHaveLength(1);
  });
});

describe('doWork', () => {
  it('also sends the automatic messages, whatever happens to the rest', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const lot = [
      {
        id: 'a',
        attempt: 1,
        to: '9',
        template: 'x',
        params: {},
        code: 'c',
        about: 'x',
        pg_id: 'p',
      },
    ];
    // The first part breaks on a message it can't read.
    const t = setup([[{ id: 1 }]], undefined, [lot, lot]);
    await doWork(t.deps);
    expect(t.names.filter((n) => n === 'wa_claim_alerts')).toHaveLength(3);
    expect(t.names.filter((n) => n === 'wa_alert_result')).toHaveLength(2);
  });
});
