import { createClient } from '@supabase/supabase-js';
import type { Database } from '@dwelldesk/db';
import { env } from '../env';

/**
 * Anonymous client for tenant links (/t/…). No cookies, no session: the token is the only
 * credential, checked by security-definer functions in Postgres.
 */
export function createAnonClient() {
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
