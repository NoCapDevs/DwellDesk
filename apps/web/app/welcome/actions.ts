'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { fromDb, fromZod, type ActionResult } from '@/lib/action';
import { createClient } from '@/lib/supabase/server';

const schema = z.object({
  name: z.string().trim().min(1, "Enter your PG's name").max(120, 'Keep it under 120 letters'),
});

export async function createOrganization(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult | null> {
  const parsed = schema.safeParse({ name: form.get('name') });
  if (!parsed.success) return fromZod(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_organization', { p_name: parsed.data.name });
  if (error) return fromDb(error);
  redirect('/owner/setup');
}
