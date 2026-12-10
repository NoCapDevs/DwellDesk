'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { fail, formObject, fromDb, fromZod, type ActionResult } from '@/lib/action';
import { propertySchema, toSettingsRow } from '@/lib/property-schema';
import { rememberProperty, requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export async function saveProperty(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult | null> {
  const ctx = await requireOwner();
  const parsed = propertySchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  const supabase = await createClient();

  let propertyId = v.propertyId;
  if (propertyId) {
    // RLS ensures the owner can only update properties of their own org.
    const { error } = await supabase
      .from('properties')
      .update({ name: v.name, city: v.city, address: v.address })
      .eq('id', propertyId);
    if (error) {
      if (error.code === '23505')
        return fail('duplicate', 'You already have a building with this name.', {
          name: 'You already have a building with this name.',
        });
      return fromDb(error);
    }
  } else {
    const { data, error } = await supabase.rpc('create_property', {
      p_org_id: ctx.orgId,
      p_name: v.name,
      p_city: v.city,
      // The SQL function trims and turns '' into null.
      p_address: v.address ?? '',
    });
    if (error) {
      if (error.code === '23505')
        return fail('duplicate', 'You already have a building with this name.', {
          name: 'You already have a building with this name.',
        });
      return fromDb(error);
    }
    propertyId = data;
    await rememberProperty(propertyId);
  }

  const { error: settingsError, count } = await supabase
    .from('property_settings')
    .update(toSettingsRow(v), { count: 'exact' })
    .eq('property_id', propertyId);
  if (settingsError) return fromDb(settingsError);
  if (count !== 1) return fail('not_found', 'Building not found.');

  revalidatePath('/', 'layout');
  // New building → next step is adding rooms.
  if (!v.propertyId) redirect('/owner/beds?added=building');
  return { ok: true, data: undefined };
}
