'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { rupees } from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { propertySchema, toSettingsRow } from '@/lib/property-schema';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/** PG settings after go-live. New PGs go through the five setup steps (/setup?new=1). */
export async function saveProperty(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult | null> {
  await requireOwner();
  const parsed = propertySchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  if (!v.propertyId) return fail('not_found', 'PG not found.');
  const supabase = await createClient();

  // RLS ensures the owner can only update properties of their own org.
  const { error } = await supabase
    .from('properties')
    .update({ name: v.name, area: v.area ?? null, city: v.city, address: v.address })
    .eq('id', v.propertyId);
  if (error) {
    if (error.code === '23505')
      return fail('duplicate', 'You already have a PG with this name.', {
        name: 'You already have a PG with this name.',
      });
    return fromDb(error);
  }

  const { error: settingsError, count } = await supabase
    .from('property_settings')
    .update(toSettingsRow(v), { count: 'exact' })
    .eq('property_id', v.propertyId);
  if (settingsError) return fromDb(settingsError);
  if (count !== 1) return fail('not_found', 'PG not found.');

  revalidatePath('/', 'layout');
  return ok(undefined);
}

/** Standard rent per bed, by room size: what joining links start from. */
export async function saveStandardRents(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult | null> {
  const ctx = await requireOwner();
  if (!ctx.current) return fail('not_found', 'PG not found.');
  const rents: { beds: number; rent: number }[] = [];
  const fieldErrors: Record<string, string> = {};
  for (const [key, value] of form) {
    const m = /^rent-(\d{1,2})$/.exec(key);
    if (!m) continue;
    const raw = String(value).replace(/[,\s₹]/g, '');
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || n < 1 || n > 1_000_000)
      fieldErrors[key] = 'Enter the rent per bed in rupees';
    else rents.push({ beds: Number(m[1]), rent: rupees(n) });
  }
  if (Object.keys(fieldErrors).length > 0)
    return fail('invalid_input', 'Please check the rents.', fieldErrors);
  const id = z.uuid().parse(ctx.current.id);
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_standard_rents', { p_property_id: id, p_rents: rents });
  if (error) return fromDb(error);
  revalidatePath('/owner/setup');
  return ok(undefined);
}
