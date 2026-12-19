import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { PropertyForm } from './PropertyForm';
import { StandardRents } from './StandardRents';

export const metadata: Metadata = { title: 'PG' };

/** PG settings for a live PG. Adding a PG goes through the five setup steps. */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const ctx = await requireOwner();
  if ((await searchParams).new === '1' || !ctx.current) redirect('/setup?new=1');
  const pg = ctx.current;

  const supabase = await createClient();
  const [{ data: s }, { data: rents }, { data: rooms }] = await Promise.all([
    supabase.from('property_settings').select('*').eq('property_id', pg.id).single().throwOnError(),
    supabase
      .from('standard_rents')
      .select('beds_per_room, rent')
      .eq('property_id', pg.id)
      .throwOnError(),
    supabase.from('rooms').select('beds(id)').eq('property_id', pg.id).throwOnError(),
  ]);
  const sizes = [
    ...new Set([...rooms.map((r) => r.beds.length), ...rents.map((r) => r.beds_per_room)]),
  ]
    .filter((n) => n > 0)
    .sort((a, b) => a - b);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">PG settings</h1>
        <Link
          href="/setup?new=1"
          className="min-h-tap content-center text-base font-semibold text-primary"
        >
          + Add a PG
        </Link>
      </div>
      <Link href="/owner/privacy" className="block text-base font-semibold text-primary">
        Privacy: old ID photos and downloads →
      </Link>
      {/* key: reset the form when switching PGs */}
      <PropertyForm
        key={pg.id}
        initial={{
          propertyId: pg.id,
          name: pg.name,
          area: pg.area ?? '',
          city: pg.city,
          address: pg.address ?? '',
          upiId: s.upi_id ?? '',
          payeeName: s.payee_name ?? '',
          billingMode: s.billing_mode,
          dueDay: s.due_day,
          depositMonths: s.deposit_months,
          noticeDays: s.notice_days,
          lockInMonths: s.lock_in_months,
          houseRules: s.house_rules ?? '',
          idRetentionDays: s.id_retention_days,
          lateFeeKind: s.late_fee_kind,
          lateFeeRupees: s.late_fee_amount / 100,
          lateFeeGraceDays: s.late_fee_grace_days,
          lateFeeCapRupees: s.late_fee_cap === null ? null : s.late_fee_cap / 100,
        }}
      />
      <StandardRents
        key={`rents-${pg.id}`}
        rents={sizes.map((beds) => {
          const r = rents.find((x) => x.beds_per_room === beds);
          return { beds, rupees: r ? r.rent / 100 : null };
        })}
      />
    </div>
  );
}
