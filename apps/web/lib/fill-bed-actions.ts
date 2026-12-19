'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { REWARDS } from '@/lib/fill-bed';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/** Logs a bed alert the owner is sending from their own WhatsApp. */
export async function noteBedAlert(bedId: string, enquiryId: string): Promise<ActionResult> {
  await requireOwner();
  if (!z.uuid().safeParse(bedId).success || !z.uuid().safeParse(enquiryId).success)
    return fail('invalid_input', 'Something went wrong. Please reload.');
  const { error } = await (
    await createClient()
  ).rpc('note_bed_alert', { p_bed_id: bedId, p_enquiry_id: enquiryId });
  if (error) return fromDb(error);
  revalidatePath(`/owner/fill/${bedId}`);
  return ok(undefined);
}

/** Logs a referral ask shared with residents. */
export async function noteReferralAsk(bedId: string, reward: number): Promise<ActionResult> {
  await requireOwner();
  if (!z.uuid().safeParse(bedId).success || !(REWARDS as readonly number[]).includes(reward))
    return fail('invalid_input', 'Pick a reward');
  const { error } = await (
    await createClient()
  ).rpc('note_referral_ask', { p_bed_id: bedId, p_reward: reward });
  if (error) return fromDb(error);
  revalidatePath(`/owner/fill/${bedId}`);
  return ok(undefined);
}
