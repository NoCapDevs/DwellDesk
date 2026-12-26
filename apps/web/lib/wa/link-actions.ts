'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { getSession, homeFor } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import type { LinkCode } from '@/lib/wa/links';

async function staff() {
  const session = await getSession();
  return session?.context?.current ? session.context : null;
}

/** A fresh 6-digit code for linking this person's WhatsApp to the current PG. */
export async function startWaLink(): Promise<ActionResult<LinkCode>> {
  const ctx = await staff();
  if (!ctx?.current) return fail('forbidden', 'Sign in again.');
  const { data, error } = await (
    await createClient()
  ).rpc('start_wa_link', { p_property_id: ctx.current.id });
  if (error) return fromDb(error);
  const d = data as { code: string; expires_at: string };
  revalidatePath(`${homeFor(ctx.role)}/whatsapp`);
  return ok({
    code: d.code,
    expiresAt: d.expires_at,
    msLeft: Date.parse(d.expires_at) - Date.now(),
  });
}

/** Disconnects this person's own phone, for all their PGs. */
export async function unlinkWa(): Promise<ActionResult> {
  const ctx = await staff();
  if (!ctx?.current) return fail('forbidden', 'Sign in again.');
  const { error } = await (
    await createClient()
  ).rpc('unlink_wa', { p_property_id: ctx.current.id });
  if (error) return fromDb(error);
  revalidatePath(`${homeFor(ctx.role)}/whatsapp`);
  return ok(undefined);
}

/** Turns this person's own WhatsApp messages on or off, for all their PGs; like START and STOP. */
export async function setWaAlerts(on: boolean): Promise<ActionResult> {
  const ctx = await staff();
  if (!ctx?.current) return fail('forbidden', 'Sign in again.');
  const { error } = await (await createClient()).rpc('set_my_wa_alerts', { p_on: on === true });
  if (error) return fromDb(error);
  revalidatePath(`${homeFor(ctx.role)}/whatsapp`);
  return ok(undefined);
}

/** The owner picks the one warden who can use WhatsApp for the current PG; null for nobody. */
export async function setWaWarden(userId: string | null): Promise<ActionResult> {
  const ctx = await staff();
  if (!ctx?.current || ctx.role !== 'owner') return fail('forbidden', 'Only the owner can choose.');
  if (!z.uuid().nullable().safeParse(userId).success)
    return fail('invalid_input', 'Something went wrong. Please reload.');
  const { error } = await (
    await createClient()
  ).rpc('set_wa_warden', {
    p_property_id: ctx.current.id,
    // null means nobody; the generated type doesn't know the argument is nullable.
    p_user_id: userId as string,
  });
  if (error) return fromDb(error);
  revalidatePath(`${homeFor(ctx.role)}/whatsapp`);
  return ok(undefined);
}
