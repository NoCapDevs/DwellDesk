import Link from 'next/link';
import { Card, StatusPill } from '@dwelldesk/ui';
import type { Supabase } from '@/lib/supabase/server';

interface WardenRow {
  key: string;
  name: string;
  phone: string | null;
  signedIn: boolean;
}

/** Owner home (roadmap 1.19): who looks after this PG. */
export async function loadPgWardens(
  supabase: Supabase,
  orgId: string,
  propertyId: string,
): Promise<WardenRow[]> {
  const [{ data: staff, error: sErr }, { data: invites, error: iErr }] = await Promise.all([
    supabase
      .from('staff_list')
      .select('membership_id, full_name, phone, email, property_ids')
      .eq('org_id', orgId)
      .eq('role', 'warden'),
    supabase
      .from('staff_invites')
      .select('id, full_name, phone, email, property_ids')
      .eq('org_id', orgId)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString()),
  ]);
  if (sErr) throw sErr;
  if (iErr) throw iErr;
  return [
    ...staff
      .filter((s) => (s.property_ids ?? []).includes(propertyId))
      .map((s) => ({
        key: s.membership_id!,
        name: s.full_name ?? s.email ?? 'Warden',
        phone: s.phone,
        signedIn: true,
      })),
    ...invites
      .filter((i) => (i.property_ids ?? []).includes(propertyId))
      .map((i) => ({
        key: i.id,
        name: i.full_name ?? i.email ?? 'Warden',
        phone: i.phone,
        signedIn: false,
      })),
  ];
}

export function OwnerWardens({ wardens }: { wardens: WardenRow[] }) {
  return (
    <section aria-labelledby="wardens-h" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h2 id="wardens-h" className="text-lg font-bold text-ink">
          Wardens
        </h2>
        <Link href="/owner/staff" className="text-base font-semibold text-primary">
          Manage →
        </Link>
      </div>
      {wardens.length === 0 ? (
        <Card>
          <p className="text-base">
            No warden here. You look after this PG yourself, or{' '}
            <Link href="/owner/staff" className="font-semibold text-primary">
              add a warden
            </Link>
            .
          </p>
        </Card>
      ) : (
        <Card className="p-2">
          <ul>
            {wardens.map((w) => (
              <li key={w.key} className="flex min-h-12 items-center justify-between gap-3 px-2">
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold">{w.name}</span>
                  {w.phone && (
                    <a href={`tel:${w.phone}`} className="text-sm font-semibold text-primary">
                      Call
                    </a>
                  )}
                </span>
                <StatusPill tone={w.signedIn ? 'good' : 'warn'}>
                  {w.signedIn ? 'Active' : 'Not signed in yet'}
                </StatusPill>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}
