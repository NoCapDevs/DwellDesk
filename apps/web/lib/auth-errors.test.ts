import { describe, expect, it } from 'vitest';
import { rateLimitMessage } from './auth-errors';

describe('rateLimitMessage', () => {
  it('per address: says how long to wait', () => {
    expect(
      rateLimitMessage({
        status: 429,
        code: 'over_email_send_rate_limit',
        message: 'For security purposes, you can only request this after 42 seconds.',
      }),
    ).toBe('A code was just sent. Wait 42 seconds, then send again.');
    expect(rateLimitMessage({ message: 'you can only request this after 1 second.' })).toBe(
      'Wait a second, then send the code again.',
    );
  });

  it('hourly cap on emails or SMS', () => {
    expect(
      rateLimitMessage({
        code: 'over_email_send_rate_limit',
        message: 'email rate limit exceeded',
      }),
    ).toBe('Too many sign-in emails this hour. Please try again in an hour.');
    expect(rateLimitMessage({ code: 'over_sms_send_rate_limit' })).toBe(
      'Too many sign-in messages this hour. Please try again in an hour.',
    );
  });

  it('too many tries from one network', () => {
    expect(rateLimitMessage({ code: 'over_request_rate_limit' })).toBe(
      'Too many tries from this network. Wait 5 minutes and try again.',
    );
  });

  it('anything else keeps the general message', () => {
    expect(rateLimitMessage({ status: 429 })).toBe(
      'Too many tries. Wait a few minutes and try again.',
    );
  });
});
