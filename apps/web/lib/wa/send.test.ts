import { describe, expect, it } from 'vitest';
import { selectWaSender } from './send';

describe('selectWaSender', () => {
  it('log mode outside production only', () => {
    expect(selectWaSender({ WA_SEND_MODE: 'log', VERCEL_ENV: 'preview' }).name).toBe('log');
    expect(() => selectWaSender({ WA_SEND_MODE: 'log', VERCEL_ENV: 'production' })).toThrow(
      /not allowed in production/,
    );
  });
  it('graph mode needs the number id and token', () => {
    expect(() => selectWaSender({ WA_SEND_MODE: 'graph' })).toThrow(/WA_PHONE_NUMBER_ID/);
    expect(
      selectWaSender({ WA_SEND_MODE: 'graph', WA_PHONE_NUMBER_ID: '1', WA_ACCESS_TOKEN: 't' }).name,
    ).toBe('graph');
  });
  it('refuses a missing or unknown mode', () => {
    expect(() => selectWaSender({})).toThrow(/not set/);
    expect(() => selectWaSender({ WA_SEND_MODE: 'sms' })).toThrow(/Unknown/);
  });
});
