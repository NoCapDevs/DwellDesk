import { after } from 'next/server';
import { createAnonClient } from '@/lib/supabase/anon';
import type { WaDb } from '@/lib/wa/db';
import { emailSenderFromEnv } from '@/lib/wa/email';
import { waSenderFromEnv } from '@/lib/wa/send';
import { sameSecret } from '@/lib/wa/signature';
import { doWork } from '@/lib/wa/work';

/**
 * Supabase's scheduler calls this each minute while WhatsApp work is waiting (`wa_tick`).
 * It takes no input and returns nothing: the key can only wake the worker.
 * Spec: docs/specs/2026-12-26-wa-task-2-queue/spec.md
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export function POST(request: Request): Response {
  const workKey = process.env.WA_WORK_KEY;
  const key = process.env.WA_WEBHOOK_KEY;
  if (!workKey || workKey.length < 32 || !key) {
    console.error(JSON.stringify({ msg: 'wa.not_configured' }));
    return new Response('Not configured', { status: 500 });
  }
  if (!sameSecret(request.headers.get('x-wa-work-key'), workKey)) {
    return new Response('Forbidden', { status: 403 });
  }
  let sender;
  try {
    sender = waSenderFromEnv();
  } catch {
    console.error(JSON.stringify({ msg: 'wa.not_configured' }));
    return new Response('Not configured', { status: 500 });
  }
  const site = new URL(request.url).origin;
  const email = emailSenderFromEnv();
  after(() => doWork({ db: createAnonClient() as unknown as WaDb, sender, email, key, site }));
  return new Response(null, { status: 202 });
}
