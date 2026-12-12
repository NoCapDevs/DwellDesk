import { describe, expect, it } from 'vitest';
import { maskPhone, parseSmsPayload, SmsPayloadError } from './payload';

const body = (phone: unknown, otp: unknown) =>
  JSON.stringify({ user: { id: 'u1', phone }, sms: { otp } });

describe('parseSmsPayload', () => {
  it('normalizes the phone to +91 and keeps the code', () => {
    expect(parseSmsPayload(body('919876543210', '123456'))).toEqual({
      phone: '+919876543210',
      otp: '123456',
    });
  });

  it('rejects non-Indian numbers', () => {
    expect(() => parseSmsPayload(body('14155550100', '123456'))).toThrow('Indian mobile');
  });

  it('rejects bad codes, missing fields and non-JSON', () => {
    expect(() => parseSmsPayload(body('919876543210', '12ab56'))).toThrow(SmsPayloadError);
    expect(() => parseSmsPayload(JSON.stringify({ user: {} }))).toThrow('missing');
    expect(() => parseSmsPayload('not json')).toThrow('not JSON');
  });
});

describe('maskPhone', () => {
  it('hides the middle digits', () => {
    expect(maskPhone('+919876543210')).toBe('+91•••••43210');
  });
});
