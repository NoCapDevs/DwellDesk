'use server';

import { revalidatePath } from 'next/cache';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { requireOwner } from '@/lib/session';
import { createClient, type Supabase } from '@/lib/supabase/server';

type State = ActionResult<string | undefined> | null;

export async function deleteDueIds(_prev: State, _form: FormData): Promise<State> {
  const ctx = await requireOwner();
  if (!ctx.current) return fail('invalid_input', 'Pick a PG first.');
  const result = await deleteAll(await createClient(), ctx.current.id);
  // After a failure too: the list shows what is left.
  revalidatePath('/owner/privacy');
  revalidatePath('/owner');
  return result;
}

/** The database notes at most 500 at once, and Storage takes at most 1,000. */
const GROUP = 100;

/**
 * Deletes the ID files that are due (1.19). The database stamps them, Storage removes them
 * with the owner's session (allowed only while stamped), then the database marks as deleted
 * only those whose file is really gone. Each group is finished before the next one starts, so
 * after a lost connection a second press does the rest.
 */
async function deleteAll(supabase: Supabase, propertyId: string): Promise<ActionResult<string>> {
  let deleted = 0;
  for (;;) {
    // At most 1,000 come at once, so ask again until none are left.
    const { data: docs, error } = await supabase.rpc('begin_id_deletion', {
      p_property_id: propertyId,
    });
    if (error) return fromDb(error);
    if (docs.length === 0) break;
    const before = deleted;
    for (let i = 0; i < docs.length; i += GROUP) {
      const group = docs.slice(i, i + GROUP);
      const { error: rmErr } = await supabase.storage
        .from('ids')
        .remove(group.map((d) => d.storage_path));
      if (rmErr) return fail('internal', 'Could not delete the files. Try again.');
      const { data: done, error: finErr } = await supabase.rpc('finish_id_deletion', {
        p_doc_ids: group.map((d) => d.id),
      });
      if (finErr) return fromDb(finErr);
      deleted += done;
    }
    if (deleted - before < docs.length)
      return fail('internal', 'Some files could not be deleted. Try again.');
  }
  if (deleted === 0) return ok('Nothing to delete');
  return ok(deleted === 1 ? 'Deleted 1 ID photo' : `Deleted ${deleted} ID photos`);
}
