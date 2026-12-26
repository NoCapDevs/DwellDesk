import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** Compares a given secret with ours without leaking, by timing, how much matched. */
export function sameSecret(given: string | null, expected: string): boolean {
  const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest();
  return given !== null && expected !== '' && timingSafeEqual(hash(given), hash(expected));
}

/**
 * Checks Meta's `X-Hub-Signature-256` header against the RAW request body (before JSON.parse).
 */
export function isValidSignature(
  rawBody: string,
  header: string | null,
  appSecret: string,
): boolean {
  if (!header || !header.startsWith('sha256=') || !appSecret) return false;
  const given = header.slice('sha256='.length);
  if (!/^[0-9a-f]{64}$/i.test(given)) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  return timingSafeEqual(Buffer.from(given.toLowerCase(), 'hex'), Buffer.from(expected, 'hex'));
}

/** For tests and local tools: the header Meta would send for this body. */
export function signBody(rawBody: string, appSecret: string): string {
  return 'sha256=' + createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
}
