'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { normalizeIndianPhone, PhoneError } from '@dwelldesk/core';
import { fail, formObject, fromDb, ok, type ActionResult } from '@/lib/action';
import { PHONE_SIGN_IN_ENABLED } from '@/lib/auth-config';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

const buildings = z.array(z.uuid()).min(1, 'Pick at least one PG');
const EMAIL_ERROR = 'Enter a valid email address';
const emailSchema = z.string().trim().toLowerCase().pipe(z.email(EMAIL_ERROR).max(254));

export async function inviteWarden(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult | null> {
  const ctx = await requireOwner();
  const raw = formObject(form);
  const byEmail = !PHONE_SIGN_IN_ENABLED || raw.contact === 'email';
  let contact: string;
  if (byEmail) {
    const email = emailSchema.safeParse(String(raw.email ?? ''));
    if (!email.success) return fail('invalid_input', EMAIL_ERROR, { email: EMAIL_ERROR });
    contact = email.data;
  } else {
    try {
      contact = normalizeIndianPhone(String(raw.phone ?? ''));
    } catch (e) {
      if (e instanceof PhoneError) return fail('invalid_input', e.message, { phone: e.message });
      throw e;
    }
  }
  const name = z
    .string()
    .trim()
    .min(1, "Enter the warden's name")
    .max(120, 'Keep it under 120 letters')
    .safeParse(String(raw.fullName ?? ''));
  if (!name.success) {
    const message = name.error.issues[0]!.message;
    return fail('invalid_input', message, { fullName: message });
  }
  const parsed = buildings.safeParse(raw.propertyIds ?? []);
  if (!parsed.success) {
    return fail('invalid_input', 'Pick at least one PG', {
      propertyIds: 'Pick at least one PG',
    });
  }

  const supabase = await createClient();
  const { error } = byEmail
    ? await supabase.rpc('invite_staff_email', {
        p_org_id: ctx.orgId,
        p_email: contact,
        p_property_ids: parsed.data,
        p_full_name: name.data,
      })
    : await supabase.rpc('invite_staff', {
        p_org_id: ctx.orgId,
        p_phone: contact,
        p_property_ids: parsed.data,
      });
  if (error) return fromDb(error);
  revalidatePath('/owner/staff');
  return ok(undefined);
}

export async function updateWardenBuildings(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult | null> {
  await requireOwner();
  const raw = formObject(form);
  const membershipId = z.uuid().safeParse(raw.membershipId);
  const parsed = buildings.safeParse(raw.propertyIds ?? []);
  if (!membershipId.success) return fail('invalid_input', 'Staff member not found.');
  if (!parsed.success)
    return fail('invalid_input', 'Pick at least one PG', {
      propertyIds: 'Pick at least one PG',
    });

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_staff_properties', {
    p_membership_id: membershipId.data,
    p_property_ids: parsed.data,
  });
  if (error) return fromDb(error);
  revalidatePath('/owner/staff');
  return ok(undefined);
}

export async function removeWarden(membershipId: string): Promise<ActionResult> {
  await requireOwner();
  const id = z.uuid().safeParse(membershipId);
  if (!id.success) return fail('invalid_input', 'Staff member not found.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_staff', { p_membership_id: id.data });
  if (error) return fromDb(error);
  revalidatePath('/owner/staff');
  return ok(undefined);
}

export async function cancelInvite(inviteId: string): Promise<ActionResult> {
  await requireOwner();
  const id = z.uuid().safeParse(inviteId);
  if (!id.success) return fail('invalid_input', 'Invite not found.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_staff_invite', { p_invite_id: id.data });
  if (error) return fromDb(error);
  revalidatePath('/owner/staff');
  return ok(undefined);
}
