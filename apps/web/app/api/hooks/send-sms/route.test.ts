import { createHmac, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const key = randomBytes(32);
const body = JSON.stringify({ user: { phone: '919876543210' }, sms: { otp: '123456' } });

function request(payload = body, signWith: Buffer = key): Request {
  const id = 'msg_1';
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', signWith).update(`${id}.${ts}.${payload}`).digest('base64');
  return new Request('http://localhost/api/hooks/send-sms', {
    method: 'POST',
    headers: {
      'webhook-id': id,
      'webhook-timestamp': String(ts),
      'webhook-signature': `v1,${sig}`,
    },
    body: payload,
  });
}

beforeEach(() => {
  vi.stubEnv('SEND_SMS_HOOK_SECRET', `v1,whsec_${key.toString('base64')}`);
  vi.stubEnv('SMS_PROVIDER', 'log');
  vi.stubEnv('VERCEL_ENV', '');
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/hooks/send-sms', () => {
  it('sends the code and answers 200 {}', async () => {
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(console.info).toHaveBeenCalledWith('[sms:log] code for +91•••••43210: 123456');
  });

  it('answers 401 to a bad signature without sending', async () => {
    const res = await POST(request(body, randomBytes(32)));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { http_code: 401, message: 'Unauthorized' } });
    expect(console.info).not.toHaveBeenCalled();
  });

  it('answers 400 to a non-Indian number', async () => {
    const res = await POST(
      request(JSON.stringify({ user: { phone: '14155550100' }, sms: { otp: '1' } })),
    );
    expect(res.status).toBe(400);
  });

  it('fails closed without a secret or with the log provider in production', async () => {
    vi.stubEnv('SEND_SMS_HOOK_SECRET', '');
    expect((await POST(request())).status).toBe(500);
    vi.stubEnv('SEND_SMS_HOOK_SECRET', `v1,whsec_${key.toString('base64')}`);
    vi.stubEnv('VERCEL_ENV', 'production');
    const res = await POST(request());
    expect(res.status).toBe(500);
    expect(console.info).not.toHaveBeenCalled();
  });
});
