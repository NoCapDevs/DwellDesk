'use server';

import { revalidatePath } from 'next/cache';
import type { PostgrestError } from '@supabase/supabase-js';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { filesWord } from '@/lib/files-word';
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
 * Deletes the files that are due (1.19). The database stamps them, Storage removes them with the
 * owner's session (allowed only while stamped), then the database marks as deleted only those whose
 * file is really gone. Each group is finished before the next one starts, so after a lost
 * connection a second press does the rest.
 */
async function deleteFiles(
  supabase: Supabase,
  bucket: 'ids' | 'proofs',
  begin: () => PromiseLike<{
    data: { id: string; path: string }[] | null;
    error: PostgrestError | null;
  }>,
  finish: (ids: string[]) => PromiseLike<{ data: number | null; error: PostgrestError | null }>,
): Promise<ActionResult<number>> {
  let deleted = 0;
  for (;;) {
    // Only so many come at once, so ask again until none are left.
    const { data: docs, error } = await begin();
    if (error) return fromDb(error);
    if (!docs || docs.length === 0) return ok(deleted);
    const before = deleted;
    for (let i = 0; i < docs.length; i += GROUP) {
      const group = docs.slice(i, i + GROUP);
      const { error: rmErr } = await supabase.storage.from(bucket).remove(group.map((d) => d.path));
      if (rmErr) return fail('internal', 'Could not delete the files. Try again.');
      const { data: done, error: finErr } = await finish(group.map((d) => d.id));
      if (finErr) return fromDb(finErr);
      deleted += done ?? 0;
    }
    if (deleted - before < docs.length)
      return fail('internal', 'Some files could not be deleted. Try again.');
  }
}

async function deleteAll(supabase: Supabase, propertyId: string): Promise<ActionResult<string>> {
  const of = { p_property_id: propertyId };
  const ids = await deleteFiles(
    supabase,
    'ids',
    async () => {
      const r = await supabase.rpc('begin_id_deletion', of);
      return r.error
        ? r
        : { error: null, data: r.data.map((d) => ({ id: d.id, path: d.storage_path })) };
    },
    (done) => supabase.rpc('finish_id_deletion', { p_doc_ids: done }),
  );
  if (!ids.ok) return ids;
  const screenshots = await deleteFiles(
    supabase,
    'proofs',
    async () => {
      const r = await supabase.rpc('begin_proof_deletion', of);
      return r.error
        ? r
        : { error: null, data: r.data.map((d) => ({ id: d.proof_id, path: d.storage_path })) };
    },
    (done) => supabase.rpc('finish_proof_deletion', { p_proof_ids: done }),
  );
  if (!screenshots.ok) return screenshots;
  const what = filesWord(ids.data, screenshots.data);
  return ok(what ? `Deleted ${what}` : 'Nothing to delete');
}
