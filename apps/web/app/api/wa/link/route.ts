import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

/**
 * The WhatsApp page asks this every 3 seconds while a code is on screen: is my phone connected?
 * Runs as the signed-in person; the database answers only about them.
 */
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const pg = z.uuid().safeParse(new URL(request.url).searchParams.get('pg'));
  if (!pg.success) return new Response(null, { status: 400 });
  const { data, error } = await (
    await createClient()
  ).rpc('wa_link_status', { p_property_id: pg.data });
  if (error) return new Response(null, { status: 403 });
  const { connected, number_end } = data as { connected: boolean; number_end: string | null };
  return Response.json({ connected, number_end }, { headers: { 'Cache-Control': 'no-store' } });
}
