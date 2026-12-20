import { describe, expect, it, vi } from 'vitest';
import { handleInbound, type WaDb } from './handle';
import type { WaSender } from './send';

const msg = { id: 'w1', from: '919800000001', kind: 'text' as const, body: 'LINK 123456' };

function fakeDb(inbound: unknown, reserve: unknown = { ok: true, id: 'r1' }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      const data = fn === 'wa_inbound' ? inbound : fn === 'wa_reserve_reply' ? reserve : null;
      return Promise.resolve({ data, error: null });
    },
  } as unknown as WaDb;
  return { db, calls };
}
const sender = (ok = true): WaSender & { send: ReturnType<typeof vi.fn> } => ({
  name: 'log',
  send: vi.fn().mockResolvedValue({ ok, id: ok ? 'wamid.9' : null }),
});

describe('handleInbound', () => {
  it('links, replies once and records the send', async () => {
    const { db, calls } = fakeDb({ result: 'linked', pg_name: 'Sunrise', role: 'owner' });
    const s = sender();
    expect(await handleInbound(msg, { db, sender: s, key: 'k', site: 'https://x.test' })).toBe(
      'sent',
    );
    expect(s.send).toHaveBeenCalledWith(
      '919800000001',
      expect.stringContaining('Linked to DwellDesk for Sunrise'),
      expect.anything(),
    );
    expect(calls.map((c) => c.fn)).toEqual(['wa_inbound', 'wa_reserve_reply', 'wa_reply_result']);
    expect(calls[2]!.args).toMatchObject({ p_id: 'r1', p_wa_message_id: 'wamid.9', p_sent: true });
  });
  it('a retry gets no reply', async () => {
    const { db, calls } = fakeDb({ result: 'duplicate' });
    const s = sender();
    expect(await handleInbound(msg, { db, sender: s, key: 'k', site: 'https://x.test' })).toBe(
      'no_reply',
    );
    expect(s.send).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });
  it('sends nothing when the free limits say no', async () => {
    const { db } = fakeDb({ result: 'unknown' }, { ok: false, reason: 'daily_limit' });
    const s = sender();
    expect(await handleInbound(msg, { db, sender: s, key: 'k', site: 'https://x.test' })).toBe(
      'not_allowed',
    );
    expect(s.send).not.toHaveBeenCalled();
  });
  it('a failed send gives the reserved place back', async () => {
    const { db, calls } = fakeDb({ result: 'unknown' });
    expect(
      await handleInbound(msg, { db, sender: sender(false), key: 'k', site: 'https://x.test' }),
    ).toBe('send_failed');
    expect(calls[2]!.args).toMatchObject({ p_sent: false });
  });
});
