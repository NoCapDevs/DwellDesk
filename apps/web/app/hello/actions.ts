'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

/** The warden has read the welcome: don't show it again. */
export async function markWelcomed(form: FormData): Promise<void> {
  const id = z.uuid().safeParse(form.get('membershipId'));
  if (id.success) {
    const supabase = await createClient();
    const { error } = await supabase.rpc('mark_welcomed', { p_membership_id: id.data });
    if (error) throw error;
  }
  redirect('/');
}
