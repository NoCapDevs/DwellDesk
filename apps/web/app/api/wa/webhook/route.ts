import { after } from 'next/server';
import { busy, type WaDb } from '@/lib/wa/db';
import { emailSenderFromEnv } from '@/lib/wa/email';
import { parseInbound, parseStatuses } from '@/lib/wa/payload';
import { canRetry, WaConfigError, waSenderFromEnv } from '@/lib/wa/send';
import { isValidSignature } from '@/lib/wa/signature';
import { answerMessages } from '@/lib/wa/work';
import { createAnonClient } from '@/lib/supabase/anon';

/**
 * WhatsApp Cloud API webhook: messages in, and delivery statuses of messages out.
 * Specs: docs/specs/2026-12-26-wa-task-2-queue, docs/specs/2026-12-26-whatsapp-paid-alerts
 * No service-role key: the database functions it calls check WA_WEBHOOK_KEY.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Meta's one-time check when the webhook URL is saved. */
export function GET(request: Request): Response {
  const u = new URL(request.url);
  const token = process.env.WA_VERIFY_TOKEN;
  if (
    token &&
    u.searchParams.get('hub.mode') === 'subscribe' &&
    u.searchParams.get('hub.verify_token') === token
  ) {
    return new Response(u.searchParams.get('hub.challenge') ?? '', { status: 200 });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.WA_APP_SECRET;
  const key = process.env.WA_WEBHOOK_KEY;
  if (!secret || !key) {
    console.error(JSON.stringify({ msg: 'wa.not_configured' }));
    return new Response('Not configured', { status: 500 });
  }
  const raw = await request.text();
  if (!isValidSignature(raw, request.headers.get('x-hub-signature-256'), secret)) {
    return new Response('Bad signature', { status: 401 });
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return new Response('Bad body', { status: 400 });
  }

  let sender;
  try {
    sender = waSenderFromEnv();
  } catch (error) {
    console.error(
      JSON.stringify({
        msg: 'wa.not_configured',
        reason: error instanceof WaConfigError ? error.message : 'sender',
      }),
    );
    return new Response('Not configured', { status: 500 });
  }

  const messages = parseInbound(json);
  const statuses = parseStatuses(json);
  const site = new URL(request.url).origin;
  const db = createAnonClient() as unknown as WaDb;
  // Saved before Meta hears "OK": if this fails, Meta sends it again.
  if (messages.length > 0) {
    const { error } = await db.rpc('wa_receive', { p_key: key, p_messages: messages });
    if (error) {
      console.error(JSON.stringify({ msg: 'wa.receive_failed', code: error.code }));
      return new Response('Try again', { status: 500 });
    }
  }
  let again = false;
  for (const st of statuses) {
    const { error } = await db.rpc('wa_status', {
      p_key: key,
      p_wa_message_id: st.id,
      p_ref: st.ref,
      p_status: st.status,
      p_error: st.error,
      p_retry: canRetry(Number(st.error)),
    });
    if (error) {
      console.error(JSON.stringify({ msg: 'wa.status_failed', code: error.code }));
      again ||= busy(error.code);
    }
    if (st.status === 'failed')
      console.error(JSON.stringify({ msg: 'wa.not_delivered', code: st.error }));
  }
  // The work itself waits until Meta has its answer.
  if (messages.length > 0)
    after(() => answerMessages({ db, sender, email: emailSenderFromEnv(), key, site }));
  return again ? new Response('Try again', { status: 500 }) : new Response('OK', { status: 200 });
}
