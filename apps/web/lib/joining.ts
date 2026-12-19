import { z } from 'zod';
import type { Supabase } from '@/lib/supabase/server';

/** Bed joining link (spec docs/specs/2026-12-20-bed-joining-link). */
export const JOIN_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const ID_TYPES = [
  ['aadhaar', 'Aadhaar'],
  ['pan', 'PAN card'],
  ['driving_licence', 'Driving licence'],
  ['passport', 'Passport'],
  ['voter_id', 'Voter ID'],
  ['other', 'Other'],
] as const;
export const ID_TYPE_KEYS = [
  'aadhaar',
  'pan',
  'driving_licence',
  'passport',
  'voter_id',
  'other',
] as const;
export type IdType = (typeof ID_TYPE_KEYS)[number];
export const idTypeLabel = (t: string) => ID_TYPES.find(([k]) => k === t)?.[1] ?? 'ID';

export const AMENITIES = [
  'AC',
  'Attached bathroom',
  'Balcony',
  'Wardrobe',
  'Study table',
  'Geyser',
  'Window',
] as const;

const schema = z.union([
  z.object({ state: z.literal('used') }),
  z.object({
    state: z.enum(['open', 'joined']),
    pg_name: z.string(),
    area: z.string().nullable(),
    city: z.string(),
    room: z.string(),
    bed: z.string(),
    beds_in_room: z.number(),
    join_date: z.string(),
    monthly_rent: z.number(),
    deposit: z.number(),
    notice_days: z.number(),
    lock_in_months: z.number(),
    house_rules: z.string().nullable(),
    amenities: z.array(z.string()),
    sent_by: z.string().nullable(),
    name: z.string().nullable(),
    phone: z.string().nullable(),
    id_missing: z.boolean(),
  }),
]);
export type JoinView = z.infer<typeof schema>;
export type OpenJoinView = Extract<JoinView, { state: 'open' | 'joined' }>;

/** The link as the signed-in visitor (or a stranger) sees it. */
export async function loadJoinView(supabase: Supabase, token: string): Promise<JoinView | null> {
  if (!JOIN_TOKEN_PATTERN.test(token)) return null;
  const { data, error } = await supabase.rpc('join_view', { p_token: token });
  if (error) throw error;
  return data === null ? null : schema.parse(data);
}
