import { redirect } from 'next/navigation';
import { getSession, homeFor } from '@/lib/session';

/** Staff entry: send everyone to the right place. */
export default async function Root() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!session.context) redirect('/welcome');
  redirect(homeFor(session.context.role));
}
