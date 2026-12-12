import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { ImportTenants } from '@/components/ImportTenants';
import { businessToday, loadBoard } from '@/lib/bed-board';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { importTenants } from './actions';

export const metadata: Metadata = { title: 'Import tenants' };

export default async function ImportTenantsPage() {
  const ctx = await requireOwner();
  if (!ctx.current) {
    return (
      <Card>
        <Link href="/owner/setup" className="font-semibold text-brand-700">
          Add your building first →
        </Link>
      </Card>
    );
  }
  const supabase = await createClient();
  const floors = await loadBoard(supabase, ctx.current.id);
  const beds: Record<string, string> = {};
  for (const f of floors)
    for (const r of f.rooms)
      for (const b of r.beds) beds[`${r.name.toLowerCase()}|${b.label.toUpperCase()}`] = b.status;

  return (
    <div className="space-y-4">
      <div>
        <Link href="/owner/beds" className="text-base font-semibold text-brand-700">
          ← Beds
        </Link>
        <h1 className="text-2xl font-extrabold text-brand-900">Import tenants</h1>
        <p className="text-base text-ink-muted">
          For people already staying. Paste your list once.
        </p>
      </div>
      <ImportTenants beds={beds} today={businessToday()} action={importTenants} />
    </div>
  );
}
