import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { Card, PrimaryButton } from '@dwelldesk/ui';
import { AuthLayout, Icon } from '@/components/AuthLayout';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { markWelcomed } from './actions';

export const metadata: Metadata = { title: 'Welcome' };

const welcome = z
  .object({
    membership_id: z.uuid(),
    role: z.enum(['owner', 'warden']),
    first_name: z.string(),
    added_by: z.string(),
    places: z.array(z.object({ name: z.string(), area: z.string().nullable(), city: z.string() })),
  })
  .nullable();

const CAN = [
  ['door', 'Send joining links for empty beds'],
  ['user', 'Check residents’ details'],
  ['today', 'Record cash you collect'],
  ['home', 'Look after complaints and repairs'],
] as const;

/** A warden's first sign-in: who added them, where, and what they can do (roadmap 1.2). */
export default async function HelloPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!session.context) redirect('/welcome');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('staff_welcome');
  if (error) throw error;
  const w = welcome.parse(data);
  if (!w) redirect('/');

  const places = w.places.map((p) => p.name).join(' and ') || 'your PG';
  const first = w.places[0];
  return (
    <AuthLayout
      eyebrow="Welcome"
      title={w.first_name ? `Hi ${w.first_name}` : 'Hi'}
      sub={`${w.added_by || 'Your owner'} added you as warden at ${places}.`}
    >
      <Card className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-info-tint text-info">
          <Icon name="today" className="h-5 w-5" />
        </span>
        <span className="min-w-0">
          <span className="block text-base font-bold">Warden · {first?.name ?? places}</span>
          {first && (
            <span className="block text-base text-ink-muted">
              {[first.area, first.city].filter(Boolean).join(', ')}
            </span>
          )}
        </span>
      </Card>
      <Card className="p-2">
        <ul>
          {CAN.map(([icon, text]) => (
            <li
              key={text}
              className="flex items-center gap-3 border-b border-line p-2 text-base last:border-0"
            >
              <Icon name={icon} className="h-5 w-5 text-ink-muted" />
              {text}
            </li>
          ))}
        </ul>
      </Card>
      <p className="text-sm text-ink-muted">Money totals and ID documents stay with the owner.</p>
      <form action={markWelcomed}>
        <input type="hidden" name="membershipId" value={w.membership_id} />
        <PrimaryButton type="submit">Let’s go</PrimaryButton>
      </form>
    </AuthLayout>
  );
}
