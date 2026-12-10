import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, StatusPill } from '@dwelldesk/ui';
import { countBeds, loadFloors } from '@/components/RoomList';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Home' };

interface Step {
  done: boolean;
  title: string;
  hint: string;
  href: string;
}

/**
 * Owner home. Until tenants and rent exist (1.5+), it is a setup checklist.
 * The to-do cards and collection ring of roadmap 1.18 replace it as features land.
 */
export default async function OwnerHome() {
  const ctx = await requireOwner();
  const supabase = await createClient();

  let steps: Step[];
  let bedsLine: string | null = null;
  if (!ctx.current) {
    steps = [
      {
        done: false,
        title: 'Add your building',
        hint: 'Name, city and your UPI ID',
        href: '/owner/setup',
      },
    ];
  } else {
    const [{ data: settings }, floors, { count: staffCount }] = await Promise.all([
      supabase
        .from('property_settings')
        .select('upi_id, billing_mode')
        .eq('property_id', ctx.current.id)
        .single(),
      loadFloors(supabase, ctx.current.id),
      supabase
        .from('memberships')
        .select('id', { count: 'exact', head: true })
        .eq('org_id', ctx.orgId)
        .eq('role', 'warden')
        .eq('status', 'active'),
    ]);
    const { rooms, beds } = countBeds(floors);
    bedsLine = `${rooms} rooms · ${beds} beds`;
    steps = [
      { done: true, title: 'Add your building', hint: ctx.current.name, href: '/owner/setup' },
      {
        done: Boolean(settings?.upi_id && settings.billing_mode),
        title: 'Set up rent collection',
        hint: 'Your UPI ID and how rent months work',
        href: '/owner/setup',
      },
      {
        done: beds > 0,
        title: 'Add rooms and beds',
        hint: 'A whole floor at once',
        href: '/owner/beds',
      },
      {
        done: (staffCount ?? 0) > 0,
        title: 'Add your warden',
        hint: 'Optional',
        href: '/owner/staff',
      },
    ];
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-brand-900">Get started</h1>
        {bedsLine && <p className="text-base text-ink-muted">{bedsLine}</p>}
      </div>
      <ul className="space-y-3">
        {steps.map((s) => (
          <li key={s.title}>
            <Link href={s.href} className="block">
              <Card className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-heading text-base font-bold">{s.title}</p>
                  <p className="truncate text-base text-ink-muted">{s.hint}</p>
                </div>
                {s.done ? (
                  <StatusPill tone="good">Done</StatusPill>
                ) : (
                  <StatusPill tone="warn">To do</StatusPill>
                )}
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
