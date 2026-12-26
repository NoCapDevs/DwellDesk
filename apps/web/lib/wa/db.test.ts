import { describe, expect, it, vi } from 'vitest';
import { record, type WaDb } from './db';

const busy = { data: null, error: { code: 'PGRST003' } };
const saved = { data: null, error: null };
const db = (rpc: () => Promise<unknown>) => ({ rpc }) as unknown as WaDb;

describe('record', () => {
  it('tries again while the database is busy or unreachable', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce(busy)
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(saved);
    expect(await record(db(rpc), 'wa_alert_result', { p_id: 'a' }, [0, 0, 0])).toEqual(saved);
    expect(rpc).toHaveBeenCalledTimes(3);
  });
  it('does not repeat what the database refused', async () => {
    const refused = { data: null, error: { code: '42501' } };
    const rpc = vi.fn().mockResolvedValue(refused);
    expect(await record(db(rpc), 'wa_inbound_done', { p_id: 'a' }, [0, 0])).toEqual(refused);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('gives the error back when it never works', async () => {
    const rpc = vi.fn().mockResolvedValue(busy);
    expect(await record(db(rpc), 'wa_reply_result', { p_id: 'a' }, [0, 0])).toEqual(busy);
    expect(rpc).toHaveBeenCalledTimes(3);
  });
});
