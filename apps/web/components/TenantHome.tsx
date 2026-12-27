import type { ReactNode } from 'react';
import { formatDate, formatINR, todayInKolkata } from '@dwelldesk/core';
import { AppHeader, Card, StatusPill } from '@dwelldesk/ui';
import { TenantComplaints } from '@/components/Complaints';
import { TenantLeaving } from '@/components/TenantLeaving';
import { TenantWhatsApp } from '@/components/TenantWhatsApp';
import { PaidBills, TenantBillCard } from '@/components/TenantBill';
import { loadTenantMoveOut } from '@/lib/move-out';
import { giveNotice, giveNoticeWithCode, withdrawNotice } from '@/lib/notice-actions';
import { raiseComplaint, reopenComplaint } from '@/lib/complaint-actions';
import { loadTenantComplaints } from '@/lib/complaints';
import { loadTenantView } from '@/lib/tenant-view';
import { cashIsWrong, paidCash, sendProof, uploadProof } from '@/app/t/[token]/actions';
import { methodLabel } from '@/lib/payment-label';
import { loadTenantReceipts } from '@/lib/receipt';
import { loadTenantWhatsApp } from '@/lib/tenant-whatsapp';
import { setTenantWhatsApp } from '@/lib/tenant-whatsapp-actions';
import Link from 'next/link';

const STATUS: Record<string, { text: string; tone: 'good' | 'warn' | 'bad' }> = {
  pending: { text: 'Waiting for OK', tone: 'warn' },
  rejected: { text: 'Not received', tone: 'bad' },
};

/**
 * The resident's page: rent, payments, receipts, notice, complaints. Opened from the personal
 * link (/t, no login) or signed in (/me, roadmap 1.16), where notice needs a fresh code.
 */
export async function TenantHome({
  token,
  signedIn = false,
  top,
}: {
  token: string;
  signedIn?: boolean;
  /** Above the greeting: the stay switcher on /me. */
  top?: ReactNode;
}) {
  const [v, complaints, moveOut, receipts, whatsapp] = await Promise.all([
    loadTenantView(token),
    loadTenantComplaints(token),
    loadTenantMoveOut(token),
    loadTenantReceipts(token),
    loadTenantWhatsApp(token),
  ]);

  if (!v) {
    return (
      <>
        <AppHeader place="Your PG" />
        <main className="mx-auto max-w-screen-sm space-y-4 px-4 pt-6">
          <Card className="space-y-2">
            <h1 className="text-xl font-bold">This link doesn&apos;t work</h1>
            <p className="text-base">It may be old. Ask your PG to send you a new one.</p>
          </Card>
        </main>
      </>
    );
  }

  const today = todayInKolkata(new Date());
  const open = v.bills
    .filter((b) => b.state !== 'paid' && b.total > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const paidBills = v.bills.filter((b) => b.state === 'paid' && b.total > 0);
  // Payments from before, which name no bill, and those that were not received.
  const other = v.payments.filter((p) => p.status !== 'confirmed');

  // A bill has its own receipt link: here are only those of payments without a bill.
  const linked = new Set(v.bills.flatMap((b) => b.approved.map((a) => a.paymentId)));
  const older = receipts.filter((r) => !linked.has(r.paymentId));

  return (
    <>
      <AppHeader place={v.location} />
      <main className="mx-auto max-w-screen-sm space-y-4 px-4 pb-16 pt-4">
        {top}
        <div>
          <h1 className="text-2xl font-bold text-ink">Hi {v.firstName}</h1>
          {v.place && <p className="text-base text-ink-muted">{v.place}</p>}
          {v.moveOut && (
            <p className="text-base text-ink-muted">Leaving on {formatDate(v.moveOut, true)}</p>
          )}
        </div>

        {open.length === 0 && (
          <Card>
            <p className="text-2xl font-bold text-ink">All paid</p>
            {v.advance > 0 && (
              <p className="text-base">You have {formatINR(v.advance)} paid in advance.</p>
            )}
          </Card>
        )}
        {open.length > 1 && (
          <p className="text-base">
            <b className="num">{formatINR(v.due)}</b> left on {open.length} bills, oldest first.
          </p>
        )}
        {open.map((b) => (
          <TenantBillCard
            key={b.id}
            bill={b}
            token={token}
            today={today}
            hasWarden={v.hasWarden}
            actions={{ upload: uploadProof, send: sendProof, paidCash, cashIsWrong }}
          />
        ))}
        <PaidBills bills={paidBills} token={token} />

        {other.length > 0 && (
          <section aria-labelledby="pay-h" className="space-y-2">
            <h2 id="pay-h" className="text-lg font-bold text-ink">
              Other payments
            </h2>
            <Card className="p-3">
              <ul className="space-y-2">
                {other.map((p, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 text-base">
                    <span>
                      <span className="num font-semibold">{formatINR(p.amount)}</span> ·{' '}
                      {formatDate(p.paidOn)} · {methodLabel(p.method)}
                    </span>
                    <StatusPill tone={STATUS[p.status]!.tone}>{STATUS[p.status]!.text}</StatusPill>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}
        {older.length > 0 && (
          <section aria-labelledby="receipts-h" className="space-y-2">
            <h2 id="receipts-h" className="text-lg font-bold text-ink">
              Other receipts
            </h2>
            <Card className="p-2">
              <ul>
                {older.map((r) => (
                  <li key={r.paymentId}>
                    <Link
                      href={`/t/${token}/receipt/${r.paymentId}`}
                      className="flex min-h-12 items-center justify-between gap-2 rounded-xl px-2 text-base hover:bg-ground"
                    >
                      <span>
                        <span className="num font-semibold">{r.number}</span> ·{' '}
                        {formatDate(r.paidOn)}
                        {r.cancelled && <span className="text-ink-muted"> · cancelled</span>}
                      </span>
                      <span className="num font-semibold text-primary">
                        {formatINR(r.amount)} →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}
        {moveOut && (
          <TenantLeaving
            token={token}
            today={today}
            m={moveOut}
            give={signedIn ? giveNoticeWithCode : giveNotice}
            stepUp={signedIn}
            withdraw={withdrawNotice}
          />
        )}
        <TenantComplaints
          token={token}
          complaints={complaints}
          raise={raiseComplaint}
          reopen={reopenComplaint}
        />
        {whatsapp && (
          <TenantWhatsApp
            token={token}
            pgName={v.pgName}
            view={whatsapp}
            save={setTenantWhatsApp}
          />
        )}
      </main>
    </>
  );
}
