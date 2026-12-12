import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseSecret, verifyWebhook, WebhookVerificationError } from './webhook';

const rawKey = randomBytes(32);
const secret = `v1,whsec_${rawKey.toString('base64')}`;
const now = 1_800_000_000;
const body = JSON.stringify({ user: { phone: '919876543210' }, sms: { otp: '123456' } });

function sign(id: string, ts: number, payload: string, key: Buffer = rawKey): string {
  return `v1,${createHmac('sha256', key).update(`${id}.${ts}.${payload}`).digest('base64')}`;
}

function headers(signature: string, ts = now, id = 'msg_1') {
  return { id, timestamp: String(ts), signature };
}

describe('verifyWebhook', () => {
  it('accepts a correctly signed request', async () => {
    await expect(
      verifyWebhook(secret, headers(sign('msg_1', now, body)), body, now),
    ).resolves.toBeUndefined();
  });

  it('accepts any of several space-separated signatures', async () => {
    const sig = `v1,AAAA v2,ignored ${sign('msg_1', now, body)}`;
    await expect(verifyWebhook(secret, headers(sig), body, now)).resolves.toBeUndefined();
  });

  it('accepts secrets with or without the v1,whsec_ prefix', async () => {
    const sig = sign('msg_1', now, body);
    await expect(
      verifyWebhook(`whsec_${rawKey.toString('base64')}`, headers(sig), body, now),
    ).resolves.toBeUndefined();
    await expect(
      verifyWebhook(rawKey.toString('base64'), headers(sig), body, now),
    ).resolves.toBeUndefined();
  });

  it('rejects a signature made with another secret', async () => {
    const sig = sign('msg_1', now, body, randomBytes(32));
    await expect(verifyWebhook(secret, headers(sig), body, now)).rejects.toThrow(
      WebhookVerificationError,
    );
  });

  it('rejects a tampered body', async () => {
    const sig = sign('msg_1', now, body);
    const tampered = body.replace('919876543210', '919876543211');
    await expect(verifyWebhook(secret, headers(sig), tampered, now)).rejects.toThrow(
      'does not match',
    );
  });

  it('rejects a changed message id', async () => {
    const sig = sign('msg_1', now, body);
    await expect(verifyWebhook(secret, headers(sig, now, 'msg_2'), body, now)).rejects.toThrow(
      'does not match',
    );
  });

  it('rejects stale and future timestamps', async () => {
    const old = now - 301;
    await expect(
      verifyWebhook(secret, headers(sign('msg_1', old, body), old), body, now),
    ).rejects.toThrow('timestamp');
    const future = now + 301;
    await expect(
      verifyWebhook(secret, headers(sign('msg_1', future, body), future), body, now),
    ).rejects.toThrow('timestamp');
  });

  it('rejects missing headers and garbage signatures', async () => {
    await expect(
      verifyWebhook(secret, { id: null, timestamp: String(now), signature: 'x' }, body, now),
    ).rejects.toThrow('Missing');
    await expect(verifyWebhook(secret, headers('v1,@@@ v1, nope'), body, now)).rejects.toThrow(
      'does not match',
    );
    await expect(
      verifyWebhook(secret, headers(sign('msg_1', now, body), Number.NaN), body, now),
    ).rejects.toThrow('timestamp');
  });

  it('rejects empty or invalid secrets', () => {
    expect(() => parseSecret('v1,whsec_')).toThrow('empty');
    expect(() => parseSecret('whsec_@@@')).toThrow('base64');
  });
});
