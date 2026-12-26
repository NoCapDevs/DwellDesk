'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { createClient } from '@/lib/supabase/server';

// The database checks the person is a founder, and records each change.

const TRIED: Record<string, string> = {
  queued: 'Trying again. It goes within a minute, or at 9 am if it’s night.',
  busy: 'It’s being sent right now.',
  gone: 'Nothing to send: it was delivered or already dealt with.',
  late: 'Too late: WhatsApp allows an answer only within 24 hours.',
};

export async function tryAgain(id: string): Promise<ActionResult<string>> {
  if (!z.uuid().safeParse(id).success) return fail('invalid_input', 'Please reload the page.');
  const { data, error } = await (await createClient()).rpc('founder_try_again', { p_id: id });
  if (error) return fromDb(error);
  revalidatePath('/founders');
  return ok(TRIED[data] ?? 'Done.');
}

const change = z.object({
  pg: z.uuid().nullable(),
  part: z.enum(['answers', 'actions', 'messages', 'assistant']),
  on: z.boolean(),
});
export type SwitchChange = z.infer<typeof change>;

export async function setSwitch(input: SwitchChange): Promise<ActionResult> {
  const c = change.safeParse(input);
  if (!c.success) return fail('invalid_input', 'Please reload the page.');
  const { error } = await (
    await createClient()
  ).rpc('founder_switch', {
    // null means every PG; the generated type doesn't know the argument is nullable.
    p_property_id: c.data.pg as string,
    p_part: c.data.part,
    p_on: c.data.on,
  });
  if (error) return fromDb(error);
  revalidatePath('/founders');
  return ok(undefined);
}
