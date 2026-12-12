/**
 * Standard Webhooks signature check, as Supabase Auth signs hook requests.
 * https://www.standardwebhooks.com/ — HMAC-SHA256 over `${id}.${timestamp}.${body}`.
 * Uses Web Crypto only; `crypto.subtle.verify` compares in constant time.
 */

export const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

export type WebhookHeaders = {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
};

export class WebhookVerificationError extends Error {}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Accepts `v1,whsec_<base64>` (as Supabase shows it), `whsec_<base64>` or bare base64. */
export function parseSecret(secret: string): Uint8Array<ArrayBuffer> {
  const raw = secret
    .trim()
    .replace(/^v1,/, '')
    .replace(/^whsec_/, '');
  if (!raw) throw new WebhookVerificationError('Hook secret is empty');
  try {
    return base64ToBytes(raw);
  } catch {
    throw new WebhookVerificationError('Hook secret is not valid base64');
  }
}

export async function verifyWebhook(
  secret: string,
  headers: WebhookHeaders,
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<void> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) {
    throw new WebhookVerificationError('Missing webhook headers');
  }
  const sentAt = Number(timestamp);
  if (!Number.isInteger(sentAt) || Math.abs(nowSeconds - sentAt) > MAX_CLOCK_SKEW_SECONDS) {
    throw new WebhookVerificationError('Webhook timestamp is too old or too new');
  }

  const key = await crypto.subtle.importKey(
    'raw',
    parseSecret(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);

  for (const candidate of signature.split(' ')) {
    const [version, value] = candidate.split(',', 2);
    if (version !== 'v1' || !value) continue;
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = base64ToBytes(value);
    } catch {
      continue;
    }
    if (await crypto.subtle.verify('HMAC', key, bytes, signed)) return;
  }
  throw new WebhookVerificationError('Webhook signature does not match');
}
