import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { RateDecisionCard } from '@/components/RateDecisionCard';
import { loadApplications } from '@/lib/approvals';
import { decideRate } from '@/lib/joining-actions';
import { loadRateDecisions } from '@/lib/rate-decisions';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'New residents' };

export default async function ApprovalsPage() {
  const ctx = await requireOwner();
  const supabase = await createClient();
  const [apps, rates] = ctx.current
    ? await Promise.all([
        loadApplications(supabase, ctx.current.id),
        loadRateDecisions(supabase, ctx.current.id, ctx.userId),
      ])
    : [[], []];
  const waiting = rates.filter((d) => !d.flagged);
  const flagged = rates.filter((d) => d.flagged);
  return (
    <div className="space-y-4">
      <div>
        <Link href="/owner" className="text-base font-semibold text-primary">
          ← Home
        </Link>
        <h1 className="text-2xl font-bold text-ink">New residents</h1>
        <p className="text-base text-ink-muted">
          Everyone who joined through a link waits here for your approval.
        </p>
      </div>
      {waiting.length > 0 && (
        <section aria-labelledby="rates-h" className="space-y-2">
          <h2 id="rates-h" className="text-lg font-bold">
            To approve · {waiting.length}
          </h2>
          {waiting.map((d) => (
            <RateDecisionCard key={d.id} d={d} decide={decideRate} />
          ))}
        </section>
      )}
      {flagged.length > 0 && (
        <section aria-labelledby="flagged-h" className="space-y-2">
          <h2 id="flagged-h" className="text-lg font-bold">
            Flagged · {flagged.length}
          </h2>
          {flagged.map((d) => (
            <RateDecisionCard key={d.id} d={d} decide={decideRate} />
          ))}
        </section>
      )}
      {apps.length === 0 && rates.length > 0 ? null : apps.length === 0 ? (
        <Card>
          <p className="text-base">
            Nothing waiting. New residents join through a bed’s joining link, then wait here for
            your approval.
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {apps.map((a) => (
            <li key={a.tenancyId}>
              <Link href={`/owner/approvals/${a.tenancyId}`} className="block">
                <Card className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="font-heading text-base font-bold">{a.name}</p>
                    <p className="text-base text-ink-muted">
                      {a.place} · from {formatDate(a.joinDate)}
                    </p>
                  </div>
                  {a.idStatus === 'uploaded' ? (
                    <StatusPill tone="attention">Check</StatusPill>
                  ) : (
                    <StatusPill tone="neutral">Waiting for ID</StatusPill>
                  )}
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
