import { z } from 'zod';
import { loadBoard } from '@/lib/bed-board';
import { everyRow } from '@/lib/long-lists';
import { loadPlaces } from '@/lib/places';
import { createAnonClient } from '@/lib/supabase/anon';
import { firstNames } from '@/lib/wa/via';
import { whenIn } from '@/lib/when';
import type { Supabase } from '@/lib/supabase/server';

export * from '@/lib/complaint-categories';

/** Complaints (spec docs/specs/2026-12-13-complaints). */
export const STATUS_LABEL = { open: 'Open', in_progress: 'Being fixed', fixed: 'Fixed' } as const;
export type ComplaintStatus = keyof typeof STATUS_LABEL;
/** The page lists everything that isn't fixed, and this many that were fixed last. */
export const FIXED_SHOWN = 100;

export interface StaffComplaint {
  id: string;
  tenancyId: string;
  tenantName: string;
  place: string;
  category: string;
  note: string;
  status: ComplaintStatus;
  createdAt: string;
  hoursOpen: number;
  reopened: number;
  lastNote: string | null;
  /** "Suresh via WhatsApp, 26 Dec, 10:42 am" when that update came from there. */
  lastVia: string | null;
}

export async function loadStaffComplaints(supabase: Supabase, propertyId: string) {
  const ofThisPg = () =>
    supabase
      .from('complaints')
      .select(
        'id, tenancy_id, category, note, status, created_at, reopened, complaint_updates(note, created_at, channel, actor_id, actor_role)',
      )
      .eq('property_id', propertyId);
  const [floors, who, open, { data: fixed, error }] = await Promise.all([
    loadBoard(supabase, propertyId),
    loadPlaces(supabase, propertyId),
    everyRow(() => ofThisPg().neq('status', 'fixed')),
    ofThisPg().eq('status', 'fixed').order('fixed_at', { ascending: false }).limit(FIXED_SHOWN),
  ]);
  if (error) throw error;
  const data = [...open, ...fixed];
  const tenants: { tenancyId: string; label: string }[] = [];
  for (const f of floors)
    for (const r of f.rooms)
      for (const b of r.beds)
        if (b.tenancyId && b.tenantName)
          tenants.push({
            tenancyId: b.tenancyId,
            label: `${b.tenantName} · Room ${r.name} ${b.label}`,
          });
  const names = await firstNames(
    supabase,
    data.flatMap((c) =>
      c.complaint_updates.flatMap((u) => (u.channel === 'whatsapp' ? [u.actor_id] : [])),
    ),
  );
  const now = Date.now();
  const complaints: StaffComplaint[] = data.map((c) => {
    const notes = (c.complaint_updates ?? [])
      .filter((u) => u.note)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const last = notes[0];
    const by =
      (last?.actor_id && names.get(last.actor_id)) ||
      { owner: 'The owner', warden: 'The warden', tenant: 'The resident' }[
        last?.actor_role as 'owner' | 'warden' | 'tenant'
      ];
    return {
      id: c.id,
      tenancyId: c.tenancy_id,
      tenantName: who.get(c.tenancy_id)?.name || 'Former resident',
      place: who.get(c.tenancy_id)?.place ?? '',
      category: c.category,
      note: c.note,
      status: c.status,
      createdAt: c.created_at,
      hoursOpen: Math.floor((now - Date.parse(c.created_at)) / 3_600_000),
      reopened: c.reopened,
      lastNote: last?.note ?? null,
      lastVia:
        last?.channel === 'whatsapp' ? `${by} via WhatsApp, ${whenIn(last.created_at)}` : null,
    };
  });
  const rank = { open: 0, in_progress: 1, fixed: 2 } as const;
  complaints.sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      (a.status === 'fixed'
        ? b.createdAt.localeCompare(a.createdAt)
        : a.createdAt.localeCompare(b.createdAt)),
  );
  return { complaints, tenants };
}

const tenantSchema = z.array(
  z.object({
    id: z.string(),
    category: z.string(),
    note: z.string(),
    status: z.enum(['open', 'in_progress', 'fixed']),
    created_at: z.string(),
    can_reopen: z.boolean(),
    staff_note: z.string().nullable(),
  }),
);
export type TenantComplaint = z.infer<typeof tenantSchema>[number];

export async function loadTenantComplaints(token: string): Promise<TenantComplaint[]> {
  const { data, error } = await createAnonClient().rpc('tenant_complaints', { p_token: token });
  if (error) throw error;
  return data === null ? [] : tenantSchema.parse(data);
}
