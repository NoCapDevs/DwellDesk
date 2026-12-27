import { localDate, type Paise } from '@dwelldesk/core';
import type { ChangeBill, ChangeStay } from '@/lib/change-rent';
import type { RentBill } from '@/lib/rent-view';
import type { Supabase } from '@/lib/supabase/server';

/** Their stay and beds, for working out a bill again. RLS: staff of the PG. */
export async function loadChangeStay(
  supabase: Supabase,
  tenancyId: string,
): Promise<ChangeStay | null> {
  const { data: t } = await supabase
    .from('tenancies')
    .select(
      'join_date, bill_from, move_out_date, bed_assignments(id, bed_id, from_date, to_date, status)',
    )
    .eq('id', tenancyId)
    .maybeSingle()
    .throwOnError();
  if (!t) return null;
  return {
    joinDate: localDate(t.join_date),
    billFrom: t.bill_from ? localDate(t.bill_from) : null,
    moveOut: t.move_out_date ? localDate(t.move_out_date) : null,
    beds: t.bed_assignments
      .filter((a) => a.status !== 'cancelled')
      .map((a) => ({
        id: a.id,
        bedId: a.bed_id,
        from: localDate(a.from_date),
        to: a.to_date ? localDate(a.to_date) : null,
      })),
  };
}

/** Only rent bills have a monthly rent in them. */
export const changeBills = (bills: RentBill[]): ChangeBill[] =>
  bills.flatMap((b) =>
    b.kind === 'rent' && b.periodFrom && b.periodTo
      ? [
          {
            ...{ id: b.id, from: b.periodFrom, to: b.periodTo, left: b.left, total: b.total },
            lines: b.lines.map((l) => ({
              ...{ kind: l.kind, amount: l.amount as Paise, cancelled: l.cancelled },
            })),
          },
        ]
      : [],
  );
