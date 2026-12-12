'use server';

import { revalidatePath } from 'next/cache';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

type State = ActionResult<string | undefined> | null;

/**
 * Deletes the ID files that are due (1.19). The database stamps them, Storage removes them
 * with the owner's session (allowed only while stamped), then the database marks as deleted
 * only those whose file is really gone.
 */
export async function deleteDueIds(_prev: State, _form: FormData): Promise<State> {
  const ctx = await requireOwner();
  if (!ctx.current) return fail('invalid_input', 'Pick a building first.');
  const supabase = await createClient();
  const { data: docs, error } = await supabase.rpc('begin_id_deletion', {
    p_property_id: ctx.current.id,
  });
  if (error) return fromDb(error);
  if (!docs || docs.length === 0) return ok('Nothing to delete');
  const { error: rmErr } = await supabase.storage
    .from('ids')
    .remove(docs.map((d) => d.storage_path));
  if (rmErr) return fail('internal', 'Could not delete the files. Try again.');
  const { data: done, error: finErr } = await supabase.rpc('finish_id_deletion', {
    p_doc_ids: docs.map((d) => d.id),
  });
  if (finErr) return fromDb(finErr);
  revalidatePath('/owner/privacy');
  revalidatePath('/owner');
  if ((done ?? 0) < docs.length)
    return fail('internal', 'Some files could not be deleted. Try again.');
  return ok(done === 1 ? 'Deleted 1 ID photo' : `Deleted ${done} ID photos`);
}
