import { z } from 'zod';
import { localDate, type Paise } from '@dwelldesk/core';
import { ID_TYPE_KEYS } from '@/lib/joining';
import type { Supabase } from '@/lib/supabase/server';

/** What a resident gave when they joined. Owner only: anyone else gets null from the database. */
const paise = z
  .number()
  .int()
  .transform((n) => n as Paise);
const day = z.string().transform(localDate);
const text = z.string().nullable();

const schema = z.object({
  tenancy_id: z.string(),
  property_id: z.string(),
  status: z.enum(['pending', 'active', 'cancelled']),
  pg: z.object({ name: z.string(), address: z.string() }),
  name: z.string(),
  ...{ phone: z.string(), email: text, home_town: text, work: text },
  ...{ family_name: text, family_relation: text, family_phone: text },
  ...{ floor: text, room: text, bed: text },
  ...{ join_date: day, bill_from: day.nullable(), move_out_date: day.nullable() },
  ...{ rent: paise.nullable(), deposit: paise.nullable(), deposit_held: paise },
  rules_accepted_at: text,
  documents: z.array(
    z.object({
      id: z.string(),
      type: z.enum(ID_TYPE_KEYS),
      status: z.enum(['uploaded', 'accepted', 'rejected']),
      content_type: text,
      uploaded_at: text,
    }),
  ),
});
export type TenantDetails = z.infer<typeof schema>;

export async function loadTenantDetails(
  supabase: Supabase,
  tenancyId: string,
): Promise<TenantDetails | null> {
  if (!z.uuid().safeParse(tenancyId).success) return null;
  const { data, error } = await supabase.rpc('tenant_details', { p_tenancy_id: tenancyId });
  if (error) throw error;
  return data === null ? null : schema.parse(data);
}
