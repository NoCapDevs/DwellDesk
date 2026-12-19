'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { fail, fromDb, fromZod, type ActionResult } from '@/lib/action';
import { createClient } from '@/lib/supabase/server';

const schema = z.object({
  fullName: z.string().trim().min(1, 'Enter your name').max(120, 'Keep it under 120 letters'),
  pgName: z.string().trim().min(1, "Enter your PG's name").max(120, 'Keep it under 120 letters'),
  place: z.string().trim().min(1, 'Enter the area and city').max(200, 'Keep it under 200 letters'),
});

/** Owner sign-up, last step: name, PG, area and city. Roadmap 1.1. */
export async function createOwnerAccount(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult | null> {
  const parsed = schema.safeParse({
    fullName: form.get('fullName'),
    pgName: form.get('pgName'),
    place: form.get('place'),
  });
  if (!parsed.success) return fromZod(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_owner_account', {
    p_full_name: parsed.data.fullName,
    p_pg_name: parsed.data.pgName,
    p_area_city: parsed.data.place,
  });
  if (error) {
    // The email already has an account: say so instead of a form error.
    if (error.code === '23505') redirect('/welcome?as=owner');
    if (error.code === '22023' && /area|city/i.test(error.message)) {
      return fail('invalid_input', error.message, { place: error.message });
    }
    return fromDb(error);
  }
  redirect('/owner/setup');
}
