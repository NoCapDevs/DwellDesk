import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signBody } from '@/lib/wa/signature';

const rpc = vi.fn();
const doWork = vi.fn();
const answerMessages = vi.fn();
vi.mock('next/server', () => ({ after: (fn: () => unknown) => fn() }));
vi.mock('@/lib/supabase/anon', () => ({ createAnonClient: () => ({ rpc }) }));
vi.mock('@/lib/wa/work', () => ({ doWork, answerMessages }));

const { POST: webhook } = await import('./webhook/route');
const { POST: work } = await import('./work/route');

const WORK_KEY = 'w'.repeat(32);
beforeEach(() => {
  vi.stubEnv('WA_APP_SECRET', 's');
  vi.stubEnv('WA_WEBHOOK_KEY', 'k');
  vi.stubEnv('WA_WORK_KEY', WORK_KEY);
  vi.stubEnv('WA_SEND_MODE', 'log');
  rpc.mockReset();
  doWork.mockReset();
  answerMessages.mockReset();
});

const hi = { messages: [{ id: 'w1', from: '919800000001', type: 'text', text: { body: 'hi' } }] };
const deliver = (value: object = hi) => {
  const body = JSON.stringify({ entry: [{ changes: [{ value }] }] });
  return webhook(
    new Request('https://x.test/api/wa/webhook', {
      method: 'POST',
      body,
      headers: { 'x-hub-signature-256': signBody(body, 's') },
    }),
  );
};

describe('webhook', () => {
  it('saves before saying OK, then answers', async () => {
    rpc.mockResolvedValue({ data: 1, error: null });
    expect((await deliver()).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('wa_receive', {
      p_key: 'k',
      p_messages: [{ id: 'w1', from: '919800000001', kind: 'text', body: 'hi' }],
    });
    expect(answerMessages).toHaveBeenCalledTimes(1);
  });
  it('a failed save is an error, so Meta sends it again', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '08006' } });
    expect((await deliver()).status).toBe(500);
    expect(answerMessages).not.toHaveBeenCalled();
  });
  it('a delivery report is saved first too, and sent again when the database is busy', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const report = { statuses: [{ id: 'w2', status: 'failed', errors: [{ code: 131026 }] }] };
    rpc.mockResolvedValue({ data: true, error: null });
    expect((await deliver(report)).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      'wa_status',
      expect.objectContaining({ p_wa_message_id: 'w2', p_status: 'failed', p_error: '131026' }),
    );
    expect(answerMessages).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST003' } });
    expect((await deliver(report)).status).toBe(500);
    // Refused for good: Meta would send it again for days.
    rpc.mockResolvedValue({ data: null, error: { code: '22023' } });
    expect((await deliver(report)).status).toBe(200);
  });
});

describe('work', () => {
  const call = (key?: string) =>
    work(
      new Request('https://x.test/api/wa/work', {
        method: 'POST',
        headers: key ? { 'x-wa-work-key': key } : {},
      }),
    ).status;
  it('needs its own key', () => {
    expect(call()).toBe(403);
    expect(call('k')).toBe(403);
    expect(doWork).not.toHaveBeenCalled();
    expect(call(WORK_KEY)).toBe(202);
    expect(doWork).toHaveBeenCalledTimes(1);
  });
  it('is off without a proper key set', () => {
    vi.stubEnv('WA_WORK_KEY', 'short');
    expect(call('short')).toBe(500);
  });
});
