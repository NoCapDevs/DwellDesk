'use server';

import { revalidatePath } from 'next/cache';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { PRIVACY_NOTICE_VERSION } from '@/lib/privacy-notice';
import { createAnonClient } from '@/lib/supabase/anon';
import { TOKEN_PATTERN } from '@/lib/tenant-view';

/** The resident turns WhatsApp messages on or off. The token is the only credential. */
export async function setTenantWhatsApp(token: string, on: boolean): Promise<ActionResult> {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token))
    return fail('not_found', 'This link no longer works. Ask your PG for a new one.');
  const { error } = await createAnonClient().rpc('tenant_set_whatsapp', {
    p_token: token,
    p_on: on === true,
    p_notice_version: PRIVACY_NOTICE_VERSION,
  });
  if (error) return fromDb(error);
  revalidatePath(`/t/${token}`);
  revalidatePath('/me');
  return ok(undefined);
}
