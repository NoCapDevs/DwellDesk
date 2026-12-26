import type { Metadata } from 'next';
import { formatINR } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { businessToday } from '@/lib/bed-board';
import { lateText, loadRentOwed } from '@/lib/rent-owed';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Rent due' };

/** What each resident owes. No total: wardens never see money totals (domain rule 2). */
export default async function WardenRentPage() {
  const ctx = await requireWarden();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">You haven&apos;t been given a PG yet. Ask your owner.</p>
      </Card>
    );
  }
  const rows = await loadRentOwed(await createClient(), ctx.current.id);
  const today = businessToday();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-ink">Rent due</h1>
        <p className="text-base text-ink-muted">What each resident owes, largest first.</p>
      </div>
      <Card className="p-3">
        {rows.length === 0 ? (
          <p className="text-base">Nobody owes anything right now.</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => {
              const late = lateText(r.oldestDue, today);
              return (
                <li
                  key={r.tenancyId}
                  className="flex min-h-14 items-center justify-between gap-2 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-base font-semibold">{r.name}</span>
                    <span className="block text-sm text-ink-muted">{r.place}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="num block text-base font-bold">{formatINR(r.due)}</span>
                    {late && (
                      <StatusPill tone={r.oldestDue! < today ? 'bad' : 'warn'}>{late}</StatusPill>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
