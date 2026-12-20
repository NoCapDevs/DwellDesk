import { describe, expect, it } from 'vitest';
import { isValidSignature, signBody } from './signature';

const secret = 'test-secret';
const body = '{"entry":[]}';

describe('isValidSignature', () => {
  it('accepts the right signature', () => {
    expect(isValidSignature(body, signBody(body, secret), secret)).toBe(true);
  });
  it('rejects a changed body, a missing or short header, another secret, no secret', () => {
    const good = signBody(body, secret);
    expect(isValidSignature(body + ' ', good, secret)).toBe(false);
    expect(isValidSignature(body, null, secret)).toBe(false);
    expect(isValidSignature(body, 'sha256=abc', secret)).toBe(false);
    expect(isValidSignature(body, 'sha256=' + 'z'.repeat(64), secret)).toBe(false);
    expect(isValidSignature(body, good, 'other')).toBe(false);
    expect(isValidSignature(body, good, '')).toBe(false);
  });
});
