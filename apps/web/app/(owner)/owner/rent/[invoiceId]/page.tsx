import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card } from '@dwelldesk/ui';
import { BillDecision, Screenshots } from '@/components/BillCheck';
import { BillPill, billRows, Notice, Rows, Steps, type Row } from '@/components/RentBits';
import { loadOwnerBill, sentOf, type BillEventKind, type OwnerBill } from '@/lib/rent-desk';
import { billName, firstName, FLAG, inr, verdict } from '@/lib/rent-words';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { whenIn } from '@/lib/when';
import { approveRent, askRentAgain, flagRent, unflagRent, viewProofs } from '../actions';

export const metadata: Metadata = { title: 'Bill' };

/** What happened, in the past tense, after the name of who did it. */
const DID: Record<BillEventKind, string> = {
  screenshot_sent: 'sent a screenshot',
  cash_claimed: 'said they paid cash',
  cash_confirmed: 'confirmed the cash',
  cash_disputed: 'said the cash amount is wrong',
  cash_recorded: 'recorded cash',
  cash_changed: 'changed the cash to',
  cash_removed: 'removed the cash entry',
  to_owner: 'sent it to the owner',
  flagged: 'flagged it',
  unflagged: 'removed the flag',
  replied: 'replied to the flag',
  asked_again: 'asked for another screenshot',
  sent_back: 'asked to send it again',
  approved: 'approved',
  cash_approved: 'approved the cash',
  owner_cash: 'received cash',
  undone: 'undid the payment',
  closed: 'closed it',
  bill_changed: 'changed the bill to',
};

/** One bill: what was sent for it, what to look for, and the owner's decision. */
export default async function OwnerBillPage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const [{ invoiceId }, ctx] = await Promise.all([params, requireOwner()]);
  const b = await loadOwnerBill(await createClient(), invoiceId);
  if (!b || b.property_id !== ctx.current?.id) notFound();
  const r = b.request;
  const warden = b.warden ?? 'your warden';
  const says = r && verdict(sentOf(r), b.name, b.has_warden, b.warden);
  const line = b.lines.find((l) => !l.cancelled && l.amount > 0)?.description;
  const sent: Row[] = [];
  if (r && r.cash > 0)
    sent.push([
      `Cash recorded by ${r.cash_by ?? warden}${r.cash_at ? `, ${whenIn(r.cash_at)}` : ''}`,
      inr(r.cash),
    ]);
  if (r?.claimed && r.cash === 0) sent.push([`${firstName(b.name)} says they paid`, 'Cash']);
  if (r && r.screenshots > 0)
    sent.push([
      r.screenshots === 1 ? 'Screenshot should show' : `${r.screenshots} screenshots, together`,
      inr(r.rest),
    ]);
  const approvals = b.payments.filter((p) => p.status === 'confirmed');
  return (
    <div className="space-y-4">
      <div>
        <Link href="/owner" className="text-base font-semibold text-primary">
          ← Home
        </Link>
        <h1 className="text-2xl font-bold text-ink">
          <Link href={`/owner/residents/${b.tenancy_id}`}>{b.name}</Link>
        </h1>
        <p className="text-base text-ink-muted">
          {b.room ? `${b.floor} · Room ${b.room} · ${b.bed}` : 'Moved out'}
        </p>
      </div>

      {says && <Notice tone={says.tone}>{says.text}</Notice>}
      {r?.flag && <FlagBox flag={r.flag} warden={warden} hasWarden={b.has_warden} />}
      {r?.asked && r.asked_reason && (
        <Notice tone="warn">
          You asked: <b>{r.asked_reason}</b>
        </Notice>
      )}

      <Card className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-ink">{billName(b.bill, line)}</h2>
          <BillPill state={b.state} />
        </div>
        <Rows label="Bill" rows={billRows(b)} />
        {sent.length > 0 && (
          <div className="border-t border-line pt-2">
            <Rows label="What was sent" rows={sent} />
          </div>
        )}
        {r?.sent_at && <p className="text-sm text-ink-muted">Sent {whenIn(r.sent_at)}</p>}
      </Card>

      {r && r.screenshots > 0 && (
        <Screenshots key={r.version} requestId={r.id} count={r.screenshots} view={viewProofs} />
      )}
      {r && (
        <BillDecision
          request={r}
          left={b.left}
          resident={firstName(b.name)}
          hasWarden={b.has_warden}
          warden={warden}
          actions={{
            approve: approveRent,
            flag: flagRent,
            unflag: unflagRent,
            askAgain: askRentAgain,
            viewProofs,
          }}
        />
      )}
      <Link
        href={`/owner/residents/${b.tenancy_id}`}
        className="flex min-h-12 items-center justify-center rounded-md border border-line-strong bg-surface px-4 text-base font-semibold"
      >
        {b.left > 0 ? 'Change rent, late fee or record cash' : 'See their page'}
      </Link>

      {approvals.length > 0 && (
        <Card className="space-y-3">
          <h2 className="text-lg font-bold text-ink">Approved</h2>
          <ul className="space-y-3">
            {approvals.map((p, i) => (
              <li key={p.id} className="text-base">
                <span className="flex justify-between gap-2 font-semibold">
                  <span>
                    {p.method === 'upi' ? 'Online' : p.method === 'cash' ? 'Cash' : 'Deposit'}
                  </span>
                  <span className="num">{inr(p.amount)}</span>
                </span>
                <span className="block text-sm text-ink-muted">Sent {whenIn(p.sent_at)}</span>
                {p.decided_at && (
                  <span className="block text-sm text-ink-muted">
                    Approved {whenIn(p.decided_at)}
                  </span>
                )}
                {/* One approval, one receipt: cash and online together. */}
                {(p.request_id === null || p.request_id !== approvals[i + 1]?.request_id) && (
                  <Link
                    href={`/owner/rent/receipt/${p.id}`}
                    className="flex min-h-tap items-center font-semibold text-primary"
                  >
                    Receipt →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {b.events.length > 0 && <History bill={b} />}
    </div>
  );
}

function FlagBox({
  flag,
  warden,
  hasWarden,
}: {
  flag: NonNullable<NonNullable<OwnerBill['request']>['flag']>;
  warden: string;
  hasWarden: boolean;
}) {
  return (
    <Card className="space-y-2">
      <p className="text-base">
        <b>You flagged it: {FLAG[flag.reason]}</b>
        {flag.note && <span className="block break-words">{flag.note}</span>}
        <span className="block text-sm text-ink-muted">{whenIn(flag.at)}</span>
      </p>
      {flag.reply ? (
        <p className="border-t border-line pt-2 text-base">
          <b>
            {flag.reply.by ?? warden} replied: {flag.reply.closed ? 'closed' : 'not yet closed'}
          </b>
          <span className="block break-words">{flag.reply.note}</span>
          <span className="block text-sm text-ink-muted">{whenIn(flag.reply.at)}</span>
        </p>
      ) : (
        hasWarden && (
          <p className="border-t border-line pt-2 text-base text-ink-muted">
            Waiting for {warden} to reply
          </p>
        )
      )}
    </Card>
  );
}

function History({ bill: b }: { bill: OwnerBill }) {
  const who = { owner: 'You', warden: b.warden ?? 'Warden', tenant: firstName(b.name) };
  return (
    <details className="rounded-card border border-line bg-surface p-4">
      <summary className="min-h-tap cursor-pointer text-base font-semibold">
        Everything that happened
      </summary>
      <div className="mt-3">
        <Steps
          steps={b.events.map((e) => ({
            title: `${e.role === 'tenant' ? who.tenant : (e.by ?? who[e.role])} ${DID[e.kind]}${
              e.amount !== null && e.kind !== 'cash_removed' ? ` ${inr(e.amount)}` : ''
            }`,
            sub: `${whenIn(e.at)}${e.note ? ` · ${e.note}` : ''}`,
            state: e.kind === 'flagged' || e.kind === 'cash_disputed' ? 'bad' : 'done',
          }))}
        />
      </div>
    </details>
  );
}
