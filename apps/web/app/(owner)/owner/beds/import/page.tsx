import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { ImportTenants } from '@/components/ImportTenants';
import { businessToday, loadBoard } from '@/lib/bed-board';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { importTenants } from './actions';

export const metadata: Metadata = { title: 'Import residents' };

export default async function ImportTenantsPage() {
  const ctx = await requireOwner();
  if (!ctx.current) {
    return (
      <Card>
        <Link href="/owner/setup" className="font-semibold text-primary">
          Add your PG first →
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
        <Link href="/owner/beds" className="text-base font-semibold text-primary">
          ← Beds
        </Link>
        <h1 className="text-2xl font-bold text-ink">Import residents</h1>
        <p className="text-base text-ink-muted">
          For people already staying. Paste your list once.
        </p>
      </div>
      <ImportTenants beds={beds} today={businessToday()} action={importTenants} />
    </div>
  );
}
