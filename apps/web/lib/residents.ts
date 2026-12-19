import { z } from 'zod';

/** Existing residents' week (roadmap 1.6). Spec: docs/specs/2026-12-19-residents-week. */
export const RESIDENTS_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const RELATIONS = ['Father', 'Mother', 'Guardian', 'Sibling', 'Spouse', 'Other'] as const;

const bed = z.object({ id: z.uuid(), label: z.string(), taken: z.boolean() });
export const linkViewSchema = z
  .object({
    pg_name: z.string(),
    area: z.string().nullable(),
    city: z.string(),
    state: z.enum(['open', 'closed', 'locked']),
    closes_at: z.string(),
    notice_days: z.number(),
    house_rules: z.string().nullable(),
    confirmed: z.number(),
    mine: z
      .object({
        status: z.enum(['waiting', 'confirmed', 'rejected']),
        full_name: z.string(),
        room: z.string(),
        bed: z.string(),
      })
      .nullable(),
    floors: z.array(
      z.object({
        name: z.string(),
        rooms: z.array(z.object({ name: z.string(), beds: z.array(bed).nullable() })),
      }),
    ),
  })
  .nullable();
export type LinkView = NonNullable<z.infer<typeof linkViewSchema>>;

/** "Hi all, Sunrise is moving to DwellDesk…" for the PG's WhatsApp group. */
export function groupMessage(pgName: string, url: string, closesOn: string): string {
  return `Hi all, ${pgName} is moving to DwellDesk 🎉 Please fill your details by ${closesOn}, it takes 2 minutes: ${url}`;
}

export function reminderMessage(pgName: string, url: string, left: number): string {
  return `Reminder: ${left} of you at ${pgName} haven't filled your details yet. It takes 2 minutes: ${url}`;
}

export const whatsappShare = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
