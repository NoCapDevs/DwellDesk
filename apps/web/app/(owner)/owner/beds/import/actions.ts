'use server';

import { revalidatePath } from 'next/cache';
import { localDate, nextPeriod, parseTenantSheet, periodFor } from '@dwelldesk/core';
import { fail, fromDb, ok, type ActionResult } from '@/lib/action';
import { businessToday } from '@/lib/bed-board';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

type State = ActionResult<string | undefined> | null;

/** Re-parses on the server (never trust the preview), then imports all rows or none. */
export async function importTenants(_prev: State, form: FormData): Promise<State> {
  const ctx = await requireOwner();
  if (!ctx.current) return fail('invalid_input', 'Add your building first.');
  const text = String(form.get('sheet') ?? '');
  const today = businessToday();
  const { rows, errors } = parseTenantSheet(text, today);
  if (errors.length > 0) return fail('invalid_input', errors[0]!.message);
  if (rows.length === 0) return fail('invalid_input', 'Paste at least one tenant.');

  const supabase = await createClient();
  const { data: settings, error: sErr } = await supabase
    .from('property_settings')
    .select('billing_mode')
    .eq('property_id', ctx.current.id)
    .maybeSingle();
  if (sErr) return fromDb(sErr);
  const mode = settings?.billing_mode;
  if (!mode)
    return fail('invalid_input', 'Choose how rent months work in Building settings first.');

  const payload = rows.map((r) => {
    // Bill from the next period: the owner already collected for the current one.
    const current = periodFor(mode, r.joinDate, today);
    return {
      line: r.line,
      room: r.room,
      bed: r.bed,
      name: r.name,
      phone: r.phone,
      join_date: r.joinDate,
      rent: r.rent,
      deposit: r.deposit,
      dues: r.dues,
      bill_from: nextPeriod(current, localDate(r.joinDate)).from,
    };
  });
  const { data, error } = await supabase.rpc('import_tenants', {
    p_property_id: ctx.current.id,
    p_rows: payload,
  });
  if (error) return fromDb(error);
  revalidatePath('/owner/beds');
  revalidatePath('/owner/rent');
  return ok(data === 1 ? '1 tenant imported' : `${data} tenants imported`);
}
