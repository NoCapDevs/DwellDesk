import { afterEach, describe, expect, it, vi } from 'vitest';
import { logSender, selectSender, signInMessage, SmsConfigError } from './providers';

afterEach(() => vi.restoreAllMocks());

describe('selectSender', () => {
  it('uses the log provider outside production', () => {
    expect(selectSender({ SMS_PROVIDER: 'log' }).name).toBe('log');
    expect(selectSender({ SMS_PROVIDER: 'log', VERCEL_ENV: 'preview' }).name).toBe('log');
  });

  it('refuses the log provider in production', () => {
    expect(() => selectSender({ SMS_PROVIDER: 'log', VERCEL_ENV: 'production' })).toThrow(
      SmsConfigError,
    );
  });

  it('fails closed when the provider is missing or unknown', () => {
    expect(() => selectSender({})).toThrow('not set');
    expect(() => selectSender({ SMS_PROVIDER: '' })).toThrow('not set');
    expect(() => selectSender({ SMS_PROVIDER: 'carrier-pigeon' })).toThrow('Unknown');
  });
});

describe('logSender', () => {
  it('logs the code with a masked phone', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await logSender.send({ phone: '+919876543210', otp: '654321' }, AbortSignal.timeout(1000));
    expect(info).toHaveBeenCalledWith('[sms:log] code for +91•••••43210: 654321');
  });
});

describe('signInMessage', () => {
  it('is the fixed template text', () => {
    expect(signInMessage('123456')).toBe(
      'DwellDesk: 123456 is your sign-in code. Do not share it with anyone.',
    );
  });
});
