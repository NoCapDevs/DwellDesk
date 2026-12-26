import { redirect } from 'next/navigation';
import { z } from 'zod';
import { rememberProperty } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { viewPath } from '@/lib/wa/view';

const view = z.discriminatedUnion('state', [
  z.object({ state: z.literal('gone') }),
  z.object({ state: z.literal('sign_in') }),
  z.object({ state: z.literal('other') }),
  z.object({
    ...{ state: z.literal('resident'), template: z.string().nullable() },
    ...{ about: z.uuid().nullable(), token: z.string() },
  }),
  z.object({
    ...{ state: z.literal('staff'), role: z.enum(['owner', 'warden']), property_id: z.uuid() },
    ...{ template: z.string().nullable(), about: z.uuid().nullable() },
  }),
]);

/** A "View" button on WhatsApp (task 10). The database decides what the code opens, and for whom. */
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('wa_open_view', { p_code: code });
  if (error) throw error;
  const v = view.parse(data);
  if (v.state === 'gone' || v.state === 'other') redirect(`/w?why=${v.state}`);
  if (v.state === 'sign_in') redirect(`/w?why=sign_in&code=${code}`);
  if (v.state === 'staff') await rememberProperty(v.property_id);
  redirect(viewPath(v));
}
