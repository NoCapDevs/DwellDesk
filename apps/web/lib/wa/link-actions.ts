'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { getSession, homeFor } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

async function staff() {
  const session = await getSession();
  return session?.context?.current ? session.context : null;
}

/** A fresh 6-digit code for linking this person's WhatsApp to the current PG. */
export async function startWaLink(): Promise<ActionResult<{ code: string; expiresAt: string }>> {
  const ctx = await staff();
  if (!ctx?.current) return fail('forbidden', 'Sign in again.');
  const { data, error } = await (
    await createClient()
  ).rpc('start_wa_link', { p_property_id: ctx.current.id });
  if (error) return fromDb(error);
  const d = data as { code: string; expires_at: string };
  revalidatePath(`${homeFor(ctx.role)}/whatsapp`);
  return ok({ code: d.code, expiresAt: d.expires_at });
}

/** Unlinks a number (own, or the warden's for the owner). */
export async function unlinkWa(identityId: string): Promise<ActionResult> {
  const ctx = await staff();
  if (!ctx) return fail('forbidden', 'Sign in again.');
  if (!z.uuid().safeParse(identityId).success)
    return fail('invalid_input', 'Something went wrong. Please reload.');
  const { error } = await (await createClient()).rpc('unlink_wa', { p_identity_id: identityId });
  if (error) return fromDb(error);
  revalidatePath(`${homeFor(ctx.role)}/whatsapp`);
  return ok(undefined);
}
