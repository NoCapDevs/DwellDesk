import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { RentScreen, type BillsPreview } from '@/components/RentScreen';
import { businessToday } from '@/lib/bed-board';
import { findDueBills } from '@/lib/rent';
import { loadRentView } from '@/lib/rent-view';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import type { Paise } from '@dwelldesk/core';
import { HandoverCards } from '@/components/HandoverCards';
import { confirmHandover } from '@/lib/handover-actions';
import { loadWaitingHandovers } from '@/lib/handovers';
import {
  addCharge,
  cancelLine,
  createBills,
  decidePayment,
  newTenantLink,
  openResident,
  prepareReminders,
  recordPayment,
} from './actions';

export const metadata: Metadata = { title: 'Rent' };

export default async function OwnerRentPage() {
  const ctx = await requireOwner();
  if (!ctx.current) {
    return (
      <Card className="space-y-3">
        <p className="text-lg font-bold">Add your PG first</p>
        <Link href="/owner/setup" className="font-semibold text-primary">
          Add a PG →
        </Link>
      </Card>
    );
  }
  const supabase = await createClient();
  const today = businessToday();
  const [view, due, handovers] = await Promise.all([
    loadRentView(supabase, ctx.current.id),
    findDueBills(supabase, ctx.current.id, today),
    loadWaitingHandovers(supabase, ctx.current.id),
  ]);
  const handedOver = new Set(handovers.flatMap((h) => h.rows.map((r) => r.tenancyId)));
  const names = Object.fromEntries(
    view.tenants.filter((t) => handedOver.has(t.tenancyId)).map((t) => [t.tenancyId, t.name]),
  );
  const preview: BillsPreview = due.ready
    ? {
        needsBillingMode: false,
        count: due.bills.length,
        total: due.bills.reduce((s, b) => s + b.total, 0) as Paise,
        lateFees: due.lateFees.length,
        items: due.bills.map((b) => ({
          tenancyId: b.tenancyId,
          name: b.tenantName,
          from: b.period.from,
          to: b.period.to,
          amount: b.total,
        })),
      }
    : { needsBillingMode: true, count: 0, total: 0 as Paise, lateFees: 0, items: [] };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink">Rent</h1>
      <HandoverCards handovers={handovers} names={names} confirm={confirmHandover} />
      <RentScreen
        view={view}
        preview={preview}
        today={today}
        actions={{
          createBills,
          recordPayment,
          decidePayment,
          addCharge,
          cancelLine,
          openResident,
          prepareReminders,
          newTenantLink,
        }}
      />
    </div>
  );
}
