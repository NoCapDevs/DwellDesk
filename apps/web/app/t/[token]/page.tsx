import type { Metadata } from 'next';
import { formatDate, formatINR, localDate, rupees } from '@dwelldesk/core';
import { ActionBar, AppHeader, Card, StatusPill } from '@dwelldesk/ui';
import { demoContext } from '@/lib/demo';

export const metadata: Metadata = { title: 'Your rent', referrer: 'no-referrer' };

// Tenant page (roadmap 1.15) — shell only. No app install, no login: a personal link.
// The token is resolved server-side against a SHA-256 hash once tenant links exist (1.9).
export default async function TenantPage({ params }: { params: Promise<{ token: string }> }) {
  await params; // token intentionally unused until tenant links land

  const due = { amount: rupees(8500), by: localDate('2027-02-05') };

  return (
    <>
      <AppHeader pgName={demoContext.pgName} location={demoContext.location} />
      <main className="mx-auto max-w-screen-sm space-y-4 px-4 pb-32 pt-4">
        <h1 className="text-2xl font-extrabold text-brand-900">Hi there</h1>
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-base text-ink-muted">Rent due</p>
              <p className="num text-3xl font-extrabold">{formatINR(due.amount)}</p>
              <p className="text-base text-ink-muted">by {formatDate(due.by)}</p>
            </div>
            <StatusPill tone="warn">Preview</StatusPill>
          </div>
        </Card>
      </main>
      <ActionBar aboveNav={false}>
        <button
          type="button"
          disabled
          className="min-h-12 w-full rounded-xl bg-brand-700 px-4 font-heading text-base font-bold text-white disabled:opacity-50"
        >
          Pay by UPI
        </button>
      </ActionBar>
    </>
  );
}
