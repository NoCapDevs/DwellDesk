import { z } from 'zod';
import type { Supabase } from '@/lib/supabase/server';

/** Fill this bed (roadmap 1.10). Spec: docs/specs/2026-12-20-fill-this-bed/spec.md */
const schema = z.union([
  z.object({ opening: z.literal(false) }),
  z.object({
    opening: z.literal(true),
    room: z.string(),
    bed: z.string(),
    beds: z.number(),
    opens_on: z.string(),
    rent: z.number().nullable(),
    matches: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        phone: z.string(),
        beds: z.number().nullable(),
        move_in_month: z.string(),
        sent_at: z.string().nullable(),
      }),
    ),
    asks: z.array(z.object({ reward: z.number(), asked_at: z.string() })),
  }),
]);
export type FillBedView = z.infer<typeof schema>;
export type OpeningBed = Extract<FillBedView, { opening: true }>;

export const REWARDS = [0, 50_000, 100_000, 200_000] as const;

export async function loadFillBed(supabase: Supabase, bedId: string): Promise<FillBedView | null> {
  if (!z.uuid().safeParse(bedId).success) return null;
  const { data, error } = await supabase.rpc('fill_bed_view', { p_bed_id: bedId });
  if (error) {
    if (error.code === 'P0002') return null;
    throw error;
  }
  return schema.parse(data);
}
