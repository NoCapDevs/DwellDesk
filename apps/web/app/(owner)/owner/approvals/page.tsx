import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { loadApplications } from '@/lib/approvals';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'New tenants' };

export default async function ApprovalsPage() {
  const ctx = await requireOwner();
  const apps = ctx.current ? await loadApplications(await createClient(), ctx.current.id) : [];
  return (
    <div className="space-y-4">
      <div>
        <Link href="/owner" className="text-base font-semibold text-brand-700">
          ← Home
        </Link>
        <h1 className="text-2xl font-extrabold text-brand-900">New tenants</h1>
        <p className="text-base text-ink-muted">People who filled in a joining link.</p>
      </div>
      {apps.length === 0 ? (
        <Card>
          <p className="text-base">Nobody is waiting. Send a joining link from an empty bed.</p>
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
