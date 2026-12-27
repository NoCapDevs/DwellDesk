import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, localDate } from '@dwelldesk/core';
import { Card } from '@dwelldesk/ui';
import { deleteDueIds } from './actions';
import { DeleteIdsForm } from '@/components/Privacy';
import { loadDueIds, loadDueScreenshots, type DueId } from '@/lib/export';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Privacy' };

function why(d: DueId): string {
  if (d.reason === 'replaced') return 'Replaced by a newer photo';
  if (d.reason === 'cancelled') return 'Booking cancelled';
  return d.leftOn ? `Left on ${formatDate(localDate(d.leftOn), true)}` : 'Left';
}

const DOWNLOADS = [
  ['tenants', 'Residents', 'Names, mobiles, rooms, dates, rent'],
  ['bills', 'Bills', 'Every bill, what was paid and what is owed'],
  ['payments', 'Payments', 'Every payment, with the times it was sent and approved'],
] as const;

export default async function PrivacyPage() {
  const ctx = await requireOwner();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">Set up a PG first.</p>
      </Card>
    );
  }
  const supabase = await createClient();
  const [due, shots, { data: settings }] = await Promise.all([
    loadDueIds(supabase, ctx.current.id),
    loadDueScreenshots(supabase, ctx.current.id),
    supabase
      .from('property_settings')
      .select('id_retention_days')
      .eq('property_id', ctx.current.id)
      .single(),
  ]);
  const days = settings?.id_retention_days ?? 180;

  return (
    <div className="space-y-4">
      <div>
        <Link href="/owner/setup" className="text-base font-semibold text-primary">
          ← PG
        </Link>
        <h1 className="text-2xl font-bold text-ink">Privacy</h1>
        <p className="text-base text-ink-muted">ID photos, payment screenshots and your data.</p>
      </div>

      <section aria-labelledby="ids-h" className="space-y-2">
        <h2 id="ids-h" className="text-lg font-bold text-ink">
          Old ID photos and screenshots
        </h2>
        <p className="text-base">
          ID photos and payment screenshots are deleted {days} days after a resident leaves, and ID
          photos straight away when a booking is cancelled or a photo is replaced. The payments and
          their times stay. You can change the days in PG settings.
        </p>
        {due.count + shots === 0 ? (
          <Card>
            <p className="text-base">Nothing to delete right now.</p>
          </Card>
        ) : (
          <Card className="space-y-3">
            <ul className="divide-y divide-line">
              {due.first.map((d) => (
                <li key={d.docId} className="py-2">
                  <p className="text-base font-semibold">{d.name}</p>
                  <p className="text-sm text-ink-muted">{why(d)}</p>
                </li>
              ))}
            </ul>
            {due.count > due.first.length && (
              <p className="text-base">and {due.count - due.first.length} more</p>
            )}
            {shots > 0 && (
              <p className="text-base">
                {shots} payment {shots === 1 ? 'screenshot' : 'screenshots'} of residents who left
              </p>
            )}
            <DeleteIdsForm ids={due.count} screenshots={shots} action={deleteDueIds} />
          </Card>
        )}
      </section>

      <section aria-labelledby="dl-h" className="space-y-2">
        <h2 id="dl-h" className="text-lg font-bold text-ink">
          Download your data
        </h2>
        <p className="text-base">
          Spreadsheet files (CSV) for {ctx.current.name}. No ID photos or ID details are included.
          Each download is recorded.
        </p>
        <ul className="space-y-2">
          {DOWNLOADS.map(([kind, title, hint]) => (
            <li key={kind}>
              <a href={`/owner/export/${kind}`} download className="block">
                <Card className="flex items-center justify-between gap-3 p-3">
                  <span className="min-w-0">
                    <span className="block text-base font-semibold">{title}</span>
                    <span className="block text-sm text-ink-muted">{hint}</span>
                  </span>
                  <span className="shrink-0 text-base font-semibold text-primary">Download</span>
                </Card>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
