import type { Metadata } from 'next';
import Link from 'next/link';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { PropertyForm, type PropertyFormValues } from './PropertyForm';

export const metadata: Metadata = { title: 'Building' };

const blank: PropertyFormValues = {
  propertyId: null,
  name: '',
  city: '',
  address: '',
  upiId: '',
  payeeName: '',
  billingMode: null,
  dueDay: 5,
  noticeDays: 30,
  lockInMonths: 0,
  houseRules: '',
  idRetentionDays: 180,
  lateFeeKind: 'none',
  lateFeeRupees: 0,
  lateFeeGraceDays: 0,
  lateFeeCapRupees: null,
};

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const ctx = await requireOwner();
  const creating = (await searchParams).new === '1' || !ctx.current;

  let initial = blank;
  if (!creating && ctx.current) {
    const supabase = await createClient();
    const { data: s, error } = await supabase
      .from('property_settings')
      .select('*')
      .eq('property_id', ctx.current.id)
      .single();
    if (error) throw error;
    initial = {
      propertyId: ctx.current.id,
      name: ctx.current.name,
      city: ctx.current.city,
      address: ctx.current.address ?? '',
      upiId: s.upi_id ?? '',
      payeeName: s.payee_name ?? '',
      billingMode: s.billing_mode,
      dueDay: s.due_day,
      noticeDays: s.notice_days,
      lockInMonths: s.lock_in_months,
      houseRules: s.house_rules ?? '',
      idRetentionDays: s.id_retention_days,
      lateFeeKind: s.late_fee_kind,
      lateFeeRupees: s.late_fee_amount / 100,
      lateFeeGraceDays: s.late_fee_grace_days,
      lateFeeCapRupees: s.late_fee_cap === null ? null : s.late_fee_cap / 100,
    };
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-brand-900">
          {creating ? 'Add a building' : 'Building settings'}
        </h1>
        {!creating && (
          <Link
            href="/owner/setup?new=1"
            className="min-h-tap content-center text-base font-semibold text-brand-700"
          >
            + Add building
          </Link>
        )}
      </div>
      {!creating && (
        <Link href="/owner/privacy" className="block text-base font-semibold text-brand-700">
          Privacy: old ID photos and downloads →
        </Link>
      )}
      {/* key: reset the form when switching buildings */}
      <PropertyForm key={initial.propertyId ?? 'new'} initial={initial} />
    </div>
  );
}
