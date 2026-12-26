import { z } from 'zod';
import { createAnonClient } from './supabase/anon';

const schema = z
  .object({
    on: z.boolean(),
    /** Their PG sends messages. */
    sending: z.boolean(),
    number_end: z.string(),
  })
  .nullable();
export type TenantWhatsApp = NonNullable<z.infer<typeof schema>>;

/** Null once the stay is over, or for a wrong link. */
export async function loadTenantWhatsApp(token: string): Promise<TenantWhatsApp | null> {
  const { data, error } = await createAnonClient().rpc('tenant_whatsapp', { p_token: token });
  if (error) throw error;
  return schema.parse(data);
}
