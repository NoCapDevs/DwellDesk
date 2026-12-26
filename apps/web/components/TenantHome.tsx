import type { ReactNode } from 'react';
import { diffDays, formatDate, formatINR, todayInKolkata, upiPayLink } from '@dwelldesk/core';
import { ActionBar, AppHeader, Card, StatusPill } from '@dwelldesk/ui';
import { TenantComplaints } from '@/components/Complaints';
import { TenantLeaving } from '@/components/TenantLeaving';
import { TenantWhatsApp } from '@/components/TenantWhatsApp';
import { TenantPayForm } from '@/components/TenantPayForm';
import { loadTenantMoveOut } from '@/lib/move-out';
import { giveNotice, giveNoticeWithCode, withdrawNotice } from '@/lib/notice-actions';
import { raiseComplaint, reopenComplaint } from '@/lib/complaint-actions';
import { loadTenantComplaints } from '@/lib/complaints';
import { loadTenantView, type TenantView } from '@/lib/tenant-view';
import { submitPayment } from '@/app/t/[token]/actions';
import { methodLabel } from '@/lib/payment-label';
import { loadTenantReceipts } from '@/lib/receipt';
import { loadTenantWhatsApp } from '@/lib/tenant-whatsapp';
import { setTenantWhatsApp } from '@/lib/tenant-whatsapp-actions';
import Link from 'next/link';

function billTitle(b: TenantView['bills'][number]): string {
  if (b.kind === 'rent' && b.periodFrom && b.periodTo)
    return `Rent ${formatDate(b.periodFrom)} – ${formatDate(b.periodTo)}`;
  if (b.kind === 'deposit') return 'Security deposit';
  return b.kind === 'opening' ? 'Earlier dues' : (b.lines[0]?.description ?? 'Charge');
}

const STATUS: Record<string, { text: string; tone: 'good' | 'warn' | 'bad' }> = {
  pending: { text: 'Waiting for OK', tone: 'warn' },
  confirmed: { text: 'Received', tone: 'good' },
  rejected: { text: 'Not received', tone: 'bad' },
};

/**
 * The resident's page: rent, payments, receipts, notice, complaints. Opened from the personal
 * link (/t, no login) or signed in (/me, roadmap 1.16), where notice needs a fresh code.
 */
export async function TenantHome({
  token,
  signedIn = false,
  payOpen = false,
  top,
}: {
  token: string;
  signedIn?: boolean;
  /** Show the UPI reference form straight away. */
  payOpen?: boolean;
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
  const late = v.oldestDue ? diffDays(v.oldestDue, today) : 0;
  const payLink =
    v.upi && v.due > 0
      ? upiPayLink({
          upiId: v.upi.id,
          payee: v.upi.payee,
          amount: v.due,
          note: `Rent ${v.firstName} ${v.place ?? ''}`.trim(),
        })
      : null;
  const waiting = v.payments.some((p) => p.status === 'pending');

  return (
    <>
      <AppHeader place={v.location} />
      <main className="mx-auto max-w-screen-sm space-y-4 px-4 pb-32 pt-4">
        {top}
        <div>
          <h1 className="text-2xl font-bold text-ink">Hi {v.firstName}</h1>
          {v.place && <p className="text-base text-ink-muted">{v.place}</p>}
          {v.moveOut && (
            <p className="text-base text-ink-muted">Leaving on {formatDate(v.moveOut, true)}</p>
          )}
        </div>

        <Card>
          {v.due > 0 ? (
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base text-ink-muted">Rent due</p>
                <p className="num text-3xl font-bold">{formatINR(v.due)}</p>
                {v.oldestDue && (
                  <p className="text-base text-ink-muted">
                    {late > 0
                      ? `Was due on ${formatDate(v.oldestDue)}`
                      : `by ${formatDate(v.oldestDue)}`}
                  </p>
                )}
              </div>
              {late > 0 && (
                <StatusPill tone="bad">
                  {late === 1 ? '1 day late' : `${late} days late`}
                </StatusPill>
              )}
            </div>
          ) : (
            <div>
              <p className="text-2xl font-bold text-ink">All paid</p>
              {v.advance > 0 && (
                <p className="text-base">You have {formatINR(v.advance)} paid in advance.</p>
              )}
            </div>
          )}
          {waiting && (
            <p className="mt-2 text-base text-ink-muted">
              A payment is waiting for your PG&apos;s OK.
            </p>
          )}
        </Card>

        {v.due > 0 && (
          <details
            id="pay"
            open={payOpen}
            className="rounded-card border border-line bg-surface p-4"
          >
            <summary className="min-h-tap cursor-pointer text-base font-semibold">
              I&apos;ve paid – send the UPI reference
            </summary>
            <div className="mt-3">
              <TenantPayForm token={token} due={v.due} today={today} action={submitPayment} />
            </div>
          </details>
        )}

        <section aria-labelledby="bills-h" className="space-y-2">
          <h2 id="bills-h" className="text-lg font-bold text-ink">
            Bills
          </h2>
          {v.bills.length === 0 && <p className="text-base text-ink-muted">No bills yet.</p>}
          {v.bills.map((b) => (
            <Card key={b.id} id={`b-${b.id}`} className="space-y-1 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-base font-semibold">{billTitle(b)}</p>
                <StatusPill
                  tone={b.outstanding === 0 ? 'good' : b.dueDate < today ? 'bad' : 'warn'}
                >
                  {b.outstanding === 0 ? 'Paid' : `${formatINR(b.outstanding)} due`}
                </StatusPill>
              </div>
              <ul className="text-sm">
                {b.lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className={l.cancelled ? 'text-ink-muted line-through' : ''}>
                      {l.description}
                    </span>
                    <span className="num">{formatINR(l.amount)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </section>

        {v.payments.length > 0 && (
          <section aria-labelledby="pay-h" className="space-y-2">
            <h2 id="pay-h" className="text-lg font-bold text-ink">
              Your payments
            </h2>
            <Card className="p-3">
              <ul className="space-y-2">
                {v.payments.map((p, i) => (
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
        {receipts.length > 0 && (
          <section aria-labelledby="receipts-h" className="space-y-2">
            <h2 id="receipts-h" className="text-lg font-bold text-ink">
              Receipts
            </h2>
            <Card className="p-2">
              <ul>
                {receipts.map((r) => (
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
      {payLink && (
        <ActionBar aboveNav={false}>
          <a
            href={payLink}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 font-heading text-base font-bold text-white"
          >
            Pay {formatINR(v.due)} by UPI
          </a>
        </ActionBar>
      )}
    </>
  );
}
