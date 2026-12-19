import { redirect } from 'next/navigation';
import { getSession, homeFor } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/** Entry: send everyone to the right place. Residents with a stay go to their page (1.16). */
export default async function Root() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.context) redirect(homeFor(session.context.role));
  const { data: stays } = await (await createClient()).rpc('my_stays');
  redirect(stays?.length ? '/me' : '/welcome');
}
