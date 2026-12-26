import { describe, expect, it, vi } from 'vitest';
import type { WaDb } from './db';
import { handleMessage, type QueuedMessage } from './handle';
import type { SendResult, WaSender } from './send';

const linked = {
  result: 'linked',
  pg_name: 'Sunrise',
  role: 'owner',
  property_id: 'p',
  pgs: 1,
} as const;
const known = {
  result: 'known',
  pg_name: 'Sunrise',
  role: 'owner',
  identity_id: 'i',
  property_id: 'p',
  pgs: 1,
} as const;
const msg = (over: Partial<QueuedMessage> = {}): QueuedMessage => ({
  id: 'm1',
  attempt: 1,
  from: '919800000001',
  kind: 'text',
  body: 'hi',
  outcome: linked,
  ...over,
});

function setup(
  sent: SendResult | Error = { ok: true, id: 'wamid.9' },
  reserve: unknown = { ok: true, id: 'r1' },
) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve({ data: fn === 'wa_reserve_reply' ? reserve : null, error: null });
    },
  } as unknown as WaDb;
  const send = vi.fn(() => (sent instanceof Error ? Promise.reject(sent) : Promise.resolve(sent)));
  const sender = { name: 'log', send, sendTemplate: vi.fn() } as unknown as WaSender;
  return { deps: { db, sender, key: 'k', site: 'https://x.test' }, calls, send };
}

describe('handleMessage', () => {
  it('replies once, for that message, and records the send', async () => {
    const t = setup();
    expect(await handleMessage(msg(), t.deps)).toMatchObject({ ok: true });
    expect(t.send).toHaveBeenCalledWith(
      '919800000001',
      expect.objectContaining({
        text: expect.stringContaining('Linked to DwellDesk for Sunrise') as string,
      }),
      'r1',
      expect.anything(),
    );
    expect(t.calls.map((c) => c.fn)).toEqual(['wa_reserve_reply', 'wa_reply_result']);
    expect(t.calls[0]!.args).toMatchObject({ p_message_id: 'm1' });
    expect(t.calls[1]!.args).toMatchObject({
      p_id: 'r1',
      p_wa_message_id: 'wamid.9',
      p_sent: true,
    });
  });
  it('sends nothing when the database says no', async () => {
    for (const reason of ['daily_limit', 'window_closed', 'already_sent']) {
      const t = setup(undefined, { ok: false, reason });
      expect(await handleMessage(msg(), t.deps)).toMatchObject({ ok: true });
      expect(t.send).not.toHaveBeenCalled();
    }
  });
  it('an earlier try that may have gone out is not repeated', async () => {
    const t = setup(undefined, { ok: false, reason: 'unsure' });
    expect(await handleMessage(msg(), t.deps)).toMatchObject({
      ok: false,
      error: 'unsure',
      retry: false,
    });
    expect(t.send).not.toHaveBeenCalled();
  });
  it('a clear failure gives the reply back and asks for another try', async () => {
    const t = setup({ ok: false, id: null, error: '503', retry: true });
    expect(await handleMessage(msg(), t.deps)).toMatchObject({
      ok: false,
      error: '503',
      retry: true,
    });
    expect(t.calls[1]!.args).toMatchObject({ p_sent: false });
  });
  it('no answer from Meta: the reply stays reserved and is not tried again', async () => {
    const t = setup(new DOMException('timed out', 'TimeoutError') as Error);
    expect(await handleMessage(msg(), t.deps)).toMatchObject({
      ok: false,
      error: 'unsure',
      retry: false,
    });
    expect(t.calls.map((c) => c.fn)).toEqual(['wa_reserve_reply']);
  });
  it('figures that cannot be read are tried again, and nothing is sent', async () => {
    const t = setup();
    expect(
      await handleMessage(msg({ outcome: known, body: 'rent due' }), {
        ...t.deps,
        db: {
          rpc: () => Promise.resolve({ data: null, error: { code: '57014' } }),
        } as unknown as WaDb,
      }),
    ).toMatchObject({ ok: false, retry: true });
    expect(t.send).not.toHaveBeenCalled();
  });
  it('STOP turns alerts off; the word inside a sentence does not', async () => {
    const one = setup();
    await handleMessage(msg({ outcome: known, body: ' Stop ' }), one.deps);
    expect(one.calls[0]).toMatchObject({ fn: 'wa_set_alerts', args: { p_on: false } });
    expect(one.send).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ text: expect.stringContaining('Alerts are off') as string }),
      'r1',
      expect.anything(),
    );
    const two = setup();
    await handleMessage(msg({ outcome: known, body: 'stop the leak' }), two.deps);
    expect(two.calls.map((c) => c.fn)).not.toContain('wa_set_alerts');
  });
});
