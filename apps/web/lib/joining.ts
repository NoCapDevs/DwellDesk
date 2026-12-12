import { z } from 'zod';
import { createAnonClient } from '@/lib/supabase/anon';

/** Joining link (spec docs/specs/2026-12-14-joining-and-approval). */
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

const schema = z.object({
  pg_name: z.string(),
  property: z.object({ name: z.string(), city: z.string() }).nullable(),
  place: z.string().nullable(),
  join_date: z.string(),
  monthly_rent: z.number().nullable(),
  deposit: z.number().nullable(),
  house_rules: z.string().nullable(),
  state: z.enum(['open', 'needs_id', 'submitted', 'approved', 'cancelled']),
  first_name: z.string().nullable(),
  reject_reason: z.string().nullable(),
});
export type JoinView = z.infer<typeof schema>;

export async function loadJoinView(token: string): Promise<JoinView | null> {
  if (!JOIN_TOKEN_PATTERN.test(token)) return null;
  const { data, error } = await createAnonClient().rpc('join_view', { p_token: token });
  if (error) throw error;
  return data === null ? null : schema.parse(data);
}
