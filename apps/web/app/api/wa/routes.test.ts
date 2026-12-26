import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signBody } from '@/lib/wa/signature';

const rpc = vi.fn();
const doWork = vi.fn();
vi.mock('next/server', () => ({ after: (fn: () => unknown) => fn() }));
vi.mock('@/lib/supabase/anon', () => ({ createAnonClient: () => ({ rpc }) }));
vi.mock('@/lib/wa/work', () => ({ doWork }));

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
});

const body = JSON.stringify({
  entry: [
    {
      changes: [
        {
          value: {
            messages: [{ id: 'w1', from: '919800000001', type: 'text', text: { body: 'hi' } }],
          },
        },
      ],
    },
  ],
});
const deliver = () =>
  webhook(
    new Request('https://x.test/api/wa/webhook', {
      method: 'POST',
      body,
      headers: { 'x-hub-signature-256': signBody(body, 's') },
    }),
  );

describe('webhook', () => {
  it('saves before saying OK, then works', async () => {
    rpc.mockResolvedValue({ data: 1, error: null });
    expect((await deliver()).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('wa_receive', {
      p_key: 'k',
      p_messages: [{ id: 'w1', from: '919800000001', kind: 'text', body: 'hi' }],
    });
    expect(doWork).toHaveBeenCalledTimes(1);
  });
  it('a failed save is an error, so Meta sends it again', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '08006' } });
    expect((await deliver()).status).toBe(500);
    expect(doWork).not.toHaveBeenCalled();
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
