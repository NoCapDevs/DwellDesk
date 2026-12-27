import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate, formatINR, formatPhone } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { viewId } from '@/app/(owner)/owner/approvals/[tenancyId]/actions';
import {
  addCharge,
  cancelLine,
  changeRentOrFee,
  decidePayment,
  newTenantLink,
  prepareReminders,
  receivedCash,
} from '@/app/(owner)/owner/rent/actions';
import { ViewIdButton } from '@/components/Approval';
import { DownloadPdf } from '@/components/DownloadPdf';
import { RemindButton, TenantLinkTools } from '@/components/Reminders';
import { ResidentBills } from '@/components/ResidentMoney';
import { businessToday } from '@/lib/bed-board';
import { changeBills, loadChangeStay } from '@/lib/change-rent-data';
import { idTypeLabel } from '@/lib/joining';
import { loadRentFacts } from '@/lib/rent-facts';
import { loadResidentMoney } from '@/lib/rent-view';
import { inr } from '@/lib/rent-words';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadTenantDetails } from '@/lib/tenant-details';
import { whenIn } from '@/lib/when';

export const metadata: Metadata = { title: 'Resident' };

const phone = (p: string) => {
  try {
    return formatPhone(p);
  } catch {
    return p;
  }
};

/** One resident, for the owner: what they owe, their bills and payments, and their details. */
export default async function OwnerResidentPage({
  params,
}: {
  params: Promise<{ tenancyId: string }>;
}) {
  const [{ tenancyId }, ctx] = await Promise.all([params, requireOwner()]);
  const supabase = await createClient();
  const d = await loadTenantDetails(supabase, tenancyId);
  if (!d || d.property_id !== ctx.current?.id) notFound();
  const [money, stay, facts] = await Promise.all([
    loadResidentMoney(supabase, d.property_id, tenancyId),
    loadChangeStay(supabase, tenancyId),
    loadRentFacts(supabase, d.property_id),
  ]);
  const p = facts.people.find((x) => x.id === tenancyId);
  const due = p?.due ?? 0;
  const waiting = p?.waiting ?? 0;
  const facts2: [string, string | null][] = [
    ['Email', d.email],
    ['Home town', d.home_town],
    ['College or company', d.work],
    [
      'Family contact',
      d.family_name
        ? [d.family_name, d.family_relation, d.family_phone && phone(d.family_phone)]
            .filter(Boolean)
            .join(' · ')
        : null,
    ],
    ['Rent', d.rent ? `${formatINR(d.rent)} a month` : null],
    ['Deposit', d.deposit ? formatINR(d.deposit) : null],
    [d.join_date > businessToday() ? 'Moving in' : 'Moved in', formatDate(d.join_date, true)],
    ['Leaving', d.move_out_date ? formatDate(d.move_out_date, true) : null],
    ['House rules accepted', d.rules_accepted_at ? whenIn(d.rules_accepted_at) : null],
  ];
  return (
    <div className="space-y-4">
      <div>
        <Link href="/owner/rent" className="text-base font-semibold text-primary">
          ← Rent
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold text-ink">{d.name}</h1>
          {d.status === 'pending' && <StatusPill tone="attention">Not approved yet</StatusPill>}
          {d.status === 'cancelled' && <StatusPill tone="neutral">Cancelled</StatusPill>}
        </div>
        <p className="text-base text-ink-muted">
          {d.room ? `${d.floor} · Room ${d.room} · ${d.bed}` : 'No bed'}
        </p>
        <a
          href={`tel:${d.phone}`}
          className="inline-flex min-h-tap items-center text-base font-semibold text-primary"
        >
          {phone(d.phone)}
        </a>
      </div>

      {d.status === 'pending' && (
        <Link
          href={`/owner/approvals/${tenancyId}`}
          className="flex min-h-tap items-center text-base font-semibold text-primary"
        >
          Check their ID and approve →
        </Link>
      )}

      <Card>
        <p className="num text-3xl font-bold text-ink">
          {due > 0
            ? `${inr(due)} due`
            : waiting > 0
              ? `${inr(waiting)} to approve`
              : (p?.advance ?? 0) > 0
                ? `${inr(p!.advance)} in advance`
                : 'All paid'}
        </p>
        {due > 0 && waiting > 0 && (
          <p className="text-base text-ink-muted">{inr(waiting)} more waits for your approval</p>
        )}
      </Card>

      {d.status !== 'cancelled' && (
        <ResidentBills
          tenancyId={tenancyId}
          today={businessToday()}
          money={money}
          rent={d.rent}
          stay={d.status === 'active' ? stay : null}
          bills={changeBills(money.bills)}
          actions={{
            receivedCash,
            changeRent: changeRentOrFee,
            addCharge,
            cancelLine,
            decidePayment,
          }}
        />
      )}

      {due > 0 && (
        <RemindButton
          tenancyIds={[tenancyId]}
          prepare={prepareReminders}
          label="Remind on WhatsApp"
        />
      )}
      {d.status === 'active' && (
        <TenantLinkTools tenancyId={tenancyId} prepare={prepareReminders} renew={newTenantLink} />
      )}

      <section aria-labelledby="details-h" className="space-y-2">
        <h2 id="details-h" className="text-lg font-bold text-ink">
          Details
        </h2>
        <Card className="space-y-3">
          <dl className="space-y-2 text-base">
            {facts2.map(
              ([k, v]) =>
                v && (
                  <div key={k}>
                    <dt className="text-sm text-ink-muted">{k}</dt>
                    <dd className="break-words">{v}</dd>
                  </div>
                ),
            )}
          </dl>
          <DownloadPdf tenancyId={tenancyId} />
        </Card>
        {d.documents.map((doc) => (
          <Card key={doc.id} className="space-y-2">
            <p className="text-base font-semibold">{idTypeLabel(doc.type)}</p>
            <ViewIdButton
              docId={doc.id}
              isPdf={doc.content_type === 'application/pdf'}
              view={viewId}
            />
          </Card>
        ))}
      </section>

      {d.status === 'active' && (
        <Link
          href={`/owner/beds/move-out/${tenancyId}`}
          className="flex min-h-12 items-center justify-center text-base font-semibold text-primary"
        >
          Move-out and deposit →
        </Link>
      )}
    </div>
  );
}
