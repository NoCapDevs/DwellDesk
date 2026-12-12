import { parseSmsPayload, SmsPayloadError } from '@/lib/sms/payload';
import { selectSender, SmsConfigError } from '@/lib/sms/providers';
import { verifyWebhook, WebhookVerificationError } from '@/lib/sms/webhook';

/**
 * Supabase Auth "Send SMS" hook. Spec: docs/specs/2026-12-12-sms-hook/spec.md
 * Never logs the code (only the `log` provider does, outside production).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SEND_TIMEOUT_MS = 4000;

function hookError(status: number, message: string): Response {
  return Response.json({ error: { http_code: status, message } }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.SEND_SMS_HOOK_SECRET;
  if (!secret) {
    console.error('[sms] SEND_SMS_HOOK_SECRET is not set');
    return hookError(500, "We couldn't send the code. Try again later.");
  }

  const body = await request.text();
  try {
    await verifyWebhook(
      secret,
      {
        id: request.headers.get('webhook-id'),
        timestamp: request.headers.get('webhook-timestamp'),
        signature: request.headers.get('webhook-signature'),
      },
      body,
    );
  } catch (error) {
    if (error instanceof WebhookVerificationError) {
      console.warn(`[sms] rejected hook call: ${error.message}`);
      return hookError(401, 'Unauthorized');
    }
    throw error;
  }

  let sms;
  try {
    sms = parseSmsPayload(body);
  } catch (error) {
    if (error instanceof SmsPayloadError) return hookError(400, error.message);
    throw error;
  }

  try {
    const sender = selectSender({
      SMS_PROVIDER: process.env.SMS_PROVIDER,
      VERCEL_ENV: process.env.VERCEL_ENV,
    });
    await sender.send(sms, AbortSignal.timeout(SEND_TIMEOUT_MS));
  } catch (error) {
    const reason = error instanceof SmsConfigError ? error.message : 'provider error';
    console.error(`[sms] send failed: ${reason}`, error instanceof SmsConfigError ? '' : error);
    return hookError(500, "We couldn't send the code. Try again later.");
  }

  return Response.json({});
}
