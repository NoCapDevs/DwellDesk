import type { Metadata } from 'next';
import { Card } from '@dwelldesk/ui';
import { ComplaintsBoard } from '@/components/Complaints';
import { logComplaint, updateComplaint } from '@/lib/complaint-actions';
import { loadStaffComplaints } from '@/lib/complaints';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Complaints' };

export default async function WardenComplaintsPage({
  searchParams,
}: {
  searchParams: Promise<{ open?: string }>;
}) {
  const ctx = await requireWarden();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">You haven&apos;t been given a PG yet. Ask your owner.</p>
      </Card>
    );
  }
  const { complaints, tenants } = await loadStaffComplaints(await createClient(), ctx.current.id);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink">Complaints</h1>
      <ComplaintsBoard
        complaints={complaints}
        tenants={tenants}
        opened={(await searchParams).open ?? null}
        update={updateComplaint}
        log={logComplaint}
      />
    </div>
  );
}
