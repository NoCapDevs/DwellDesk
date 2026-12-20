import { after } from 'next/server';
import { handleInbound, type WaDb } from '@/lib/wa/handle';
import { parseInbound } from '@/lib/wa/payload';
import { selectWaSender, WaConfigError } from '@/lib/wa/send';
import { isValidSignature } from '@/lib/wa/signature';
import { createAnonClient } from '@/lib/supabase/anon';

/**
 * WhatsApp Cloud API webhook (roadmap 1.23, week 1).
 * Spec: docs/specs/2026-12-20-whatsapp-assistant/spec.md
 * No service-role key: the database functions it calls check WA_WEBHOOK_KEY.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
    sender = selectWaSender({
      WA_SEND_MODE: process.env.WA_SEND_MODE,
      WA_PHONE_NUMBER_ID: process.env.WA_PHONE_NUMBER_ID,
      WA_ACCESS_TOKEN: process.env.WA_ACCESS_TOKEN,
      WA_GRAPH_VERSION: process.env.WA_GRAPH_VERSION,
      VERCEL_ENV: process.env.VERCEL_ENV,
    });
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
  const site = new URL(request.url).origin;
  // Answer Meta at once (or it retries); do the work after the response.
  after(async () => {
    const db = createAnonClient() as unknown as WaDb;
    for (const m of messages) {
      try {
        await handleInbound(m, { db, sender, key, site });
      } catch {
        console.error(JSON.stringify({ msg: 'wa.handle_failed' }));
      }
    }
  });
  return new Response('OK', { status: 200 });
}
