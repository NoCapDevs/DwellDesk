import { z } from 'zod';
import { createAnonClient } from '@/lib/supabase/anon';
import type { Supabase } from '@/lib/supabase/server';

/** Desk QR enquiries (roadmap 1.9). Spec: docs/specs/2026-12-20-desk-qr-enquiries/spec.md */
export const ENQUIRY_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export const VISIT_TIMES = [
  ['morning', 'Morning'],
  ['afternoon', 'Afternoon'],
  ['evening', 'Evening'],
] as const;
export type VisitTime = (typeof VISIT_TIMES)[number][0];

export type EnquiryStatus = 'new' | 'visit_fixed' | 'visited' | 'link_sent' | 'moved_in' | 'closed';
export const STATUS_ORDER: readonly EnquiryStatus[] = [
  'new',
  'visit_fixed',
  'visited',
  'link_sent',
  'moved_in',
  'closed',
];
export const STATUS_LABEL: Record<EnquiryStatus, string> = {
  new: 'New',
  visit_fixed: 'Visit fixed',
  visited: 'Visited',
  link_sent: 'Link sent',
  moved_in: 'Moved in',
  closed: 'Closed',
};

export const sharing = (beds: number) => (beds === 1 ? 'Single room' : `${beds}-share`);

const viewSchema = z.object({
  pg_name: z.string(),
  area: z.string().nullable(),
  city: z.string(),
  pg_type: z.enum(['boys', 'girls', 'coliving', 'hostel']).nullable(),
  notice_days: z.number(),
  lock_in_months: z.number(),
  deposit_months: z.number(),
  house_rules: z.string().nullable(),
  opt_in_wording: z.string(),
  types: z.array(
    z.object({
      beds: z.number(),
      rent: z.number().nullable(),
      free_now: z.number(),
      opens_on: z.string().nullable(),
      amenities: z.array(z.string()),
    }),
  ),
});
export type EnquiryView = z.infer<typeof viewSchema>;

export const PG_TYPE_LABEL: Record<NonNullable<EnquiryView['pg_type']>, string> = {
  boys: 'Boys PG',
  girls: 'Girls PG',
  coliving: 'Co-living',
  hostel: 'Hostel',
};

/** What the desk QR shows. Null for an unknown link or a PG that isn't live. */
export async function loadEnquiryView(token: string): Promise<EnquiryView | null> {
  if (!ENQUIRY_TOKEN_PATTERN.test(token)) return null;
  const { data, error } = await createAnonClient().rpc('enquiry_view', { p_token: token });
  if (error) throw error;
  return data === null ? null : viewSchema.parse(data);
}

export interface Enquiry {
  id: string;
  name: string;
  phone: string;
  beds: number | null;
  moveInMonth: string;
  visitTime: VisitTime;
  optIn: boolean;
  status: EnquiryStatus;
  visitOn: string | null;
  createdAt: string;
}

export async function loadEnquiries(supabase: Supabase, propertyId: string): Promise<Enquiry[]> {
  const { data, error } = await supabase
    .from('enquiries')
    .select(
      'id, full_name, phone, beds_per_room, move_in_month, visit_time, whatsapp_opt_in, status, visit_on, created_at',
    )
    .eq('property_id', propertyId)
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) throw error;
  return data.map((e) => ({
    id: e.id,
    name: e.full_name,
    phone: e.phone,
    beds: e.beds_per_room,
    moveInMonth: e.move_in_month,
    visitTime: e.visit_time,
    optIn: e.whatsapp_opt_in,
    status: e.status,
    visitOn: e.visit_on,
    createdAt: e.created_at,
  }));
}

/** The enquiry a joining link is being made for (Rooms ?enquiry=…). */
export async function loadEnquiryForLink(
  supabase: Supabase,
  id: string | undefined,
): Promise<{ id: string; name: string; phone: string; beds: number | null } | null> {
  if (!id || !z.uuid().safeParse(id).success) return null;
  const { data, error } = await supabase
    .from('enquiries')
    .select('id, full_name, phone, beds_per_room, status')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.status === 'moved_in' || data.status === 'closed') return null;
  return { id: data.id, name: data.full_name, phone: data.phone, beds: data.beds_per_room };
}

/** "+919812345678" → "98123 45678" */
export const showPhone = (p: string) => p.replace(/^\+91(\d{5})(\d{5})$/, '$1 $2');
