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
import {
  addCharge,
  cancelLine,
  createBills,
  decidePayment,
  newTenantLink,
  prepareReminders,
  recordPayment,
} from './actions';

export const metadata: Metadata = { title: 'Rent' };

export default async function OwnerRentPage() {
  const ctx = await requireOwner();
  if (!ctx.current) {
    return (
      <Card className="space-y-3">
        <p className="text-lg font-bold">Add your building first</p>
        <Link href="/owner/setup" className="font-semibold text-brand-700">
          Add a building →
        </Link>
      </Card>
    );
  }
  const supabase = await createClient();
  const today = businessToday();
  const [view, due] = await Promise.all([
    loadRentView(supabase, ctx.current.id, today),
    findDueBills(supabase, ctx.current.id, today),
  ]);
  const preview: BillsPreview = due.ready
    ? {
        needsBillingMode: false,
        count: due.bills.length,
        total: due.bills.reduce((s, b) => s + b.total, 0) as Paise,
        lateFees: due.lateFees.length,
      }
    : { needsBillingMode: true, count: 0, total: 0 as Paise, lateFees: 0 };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-brand-900">Rent</h1>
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
          prepareReminders,
          newTenantLink,
        }}
      />
    </div>
  );
}
