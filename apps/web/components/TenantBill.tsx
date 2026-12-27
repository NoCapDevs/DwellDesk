import Link from 'next/link';
import { diffDays, formatDate, type LocalDate } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { BillPill, billRows, Notice, Rows, Steps } from '@/components/RentBits';
import {
  AttachScreenshot,
  CashIsWrong,
  ConfirmCash,
  SendPayment,
  type SendActions,
} from '@/components/SendPayment';
import { billName, FLAG_FOR_TENANT, inr } from '@/lib/rent-words';
import type { TenantBill } from '@/lib/tenant-view';
import { whenIn } from '@/lib/when';

/** One unpaid bill on the resident's page: what it is, where it stands, and what to do next. */
export function TenantBillCard({
  bill: b,
  token,
  today,
  hasWarden,
  actions,
}: {
  bill: TenantBill;
  token: string;
  today: LocalDate;
  hasWarden: boolean;
  actions: SendActions;
}) {
  const late = diffDays(b.dueDate, today);
  const lineName = b.lines.find((l) => !l.cancelled)?.description;
  const title = billName(b, lineName);
  const paid = b.total - b.left;
  // Once the rest is sent too, the whole bill waits: nothing is left for them to pay.
  const partCash =
    b.cash > 0 && b.cash < b.left && ['part_cash', 'screenshot_needed'].includes(b.state);
  const rows = billRows({ lines: b.lines, total: b.total, paid });
  if (partCash)
    rows.push(
      [`Cash recorded by ${b.cashBy ?? 'your warden'}`, `−${inr(b.cash)}`],
      ['Left to pay', inr(b.rest), 'total'],
    );
  return (
    <div id={`b-${b.id}`} role="group" aria-label={title} className="scroll-mt-20 space-y-3">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-ink">{title}</h2>
          <BillPill state={b.state} />
        </div>
        <div>
          <p className="num text-3xl font-bold">{inr(partCash ? b.rest : b.left)}</p>
          <p className="flex flex-wrap items-center gap-2 text-base text-ink-muted">
            {late > 0 ? `Was due on ${formatDate(b.dueDate)}` : `Due by ${formatDate(b.dueDate)}`}
            {late > 0 && b.sentAt === null && (
              <StatusPill tone="bad">{late === 1 ? '1 day late' : `${late} days late`}</StatusPill>
            )}
          </p>
        </div>
        <Rows rows={rows} label="What it is made of" />
        <Approvals bill={b} token={token} />
      </Card>
      <NextStep b={b} to={{ token, invoiceId: b.id, actions }} hasWarden={hasWarden} />
    </div>
  );
}

function NextStep({
  b,
  to,
  hasWarden,
}: {
  b: TenantBill;
  to: { token: string; invoiceId: string; actions: SendActions };
  hasWarden: boolean;
}) {
  const by = b.cashBy ?? 'Your warden';
  const box = (title: string, text: string, body: React.ReactNode) => (
    <Card className="space-y-3">
      <div>
        <h3 className="text-lg font-bold text-ink">{title}</h3>
        <p className="text-base text-ink-muted">{text}</p>
      </div>
      {body}
    </Card>
  );
  const asked = b.askedReason && (
    <Notice tone="warn">
      The owner asked: <b>{b.askedReason}</b>
    </Notice>
  );

  switch (b.state) {
    case 'not_paid':
    case 'part_paid':
      return box(
        'Send your payment',
        `First pay at the PG desk, the way you usually do. Then send it here.`,
        <>
          {asked}
          <SendPayment to={to} who={hasWarden ? 'warden' : 'owner'} />
        </>,
      );
    case 'screenshot_needed':
      return box(
        'Send another screenshot',
        'Your earlier screenshot is kept.',
        <>
          {asked}
          <AttachScreenshot to={to} />
          {b.cash > 0 && <CashIsWrong to={to} />}
        </>,
      );
    case 'part_cash':
      return box(
        `Pay the remaining ${inr(b.rest)}`,
        `${by} recorded ${inr(b.cash)} cash from you. Pay the rest at the PG desk, then add the screenshot.`,
        <>
          {asked}
          <AttachScreenshot to={to} />
          <CashIsWrong to={to} />
        </>,
      );
    case 'paid':
      return null;
  }

  const onlyCash = b.screenshots === 0 && b.cash >= b.left;
  if (b.state === 'waiting' && onlyCash && !b.cashConfirmed)
    return box(
      'Did you pay this in cash?',
      `${by} recorded ${inr(b.cash)} cash from you.`,
      <>
        <ConfirmCash to={to} />
        <CashIsWrong to={to} />
      </>,
    );

  const flagged = b.state === 'flagged';
  const why = b.flagReason
    ? FLAG_FOR_TENANT[b.flagReason]
    : b.disputed
      ? 'You said the cash amount is wrong'
      : null;
  return (
    <Card className="space-y-3">
      <h3 className="text-lg font-bold text-ink">
        {flagged ? 'The owner is checking' : 'Waiting for approval'}
      </h3>
      {why && (
        <p className="text-base">
          {why}. {hasWarden ? 'Your warden may speak to you.' : 'The owner may speak to you.'}
        </p>
      )}
      <Steps
        steps={[
          {
            title: 'Sent for approval',
            sub: b.sentAt ? whenIn(b.sentAt) : 'Recorded',
            state: 'done',
          },
          {
            title: flagged ? 'Being checked' : 'Owner checks it',
            sub: 'Your bill here changes when they approve',
            state: flagged ? 'bad' : 'now',
          },
          { title: 'Paid', sub: 'Your receipt will be here', state: 'next' },
        ]}
      />
      <Rows
        rows={[
          ...(b.cash > 0
            ? [[`Cash recorded by ${by}`, inr(b.cash)] as [string, string]]
            : b.claimed
              ? [['Cash', 'Sent'] as [string, string]]
              : []),
          ...(b.screenshots > 0
            ? [
                [
                  'Online',
                  `${b.screenshots} ${b.screenshots === 1 ? 'screenshot' : 'screenshots'}`,
                ] as [string, string],
              ]
            : []),
        ]}
      />
      {b.cash > 0 && !b.disputed && !flagged && <CashIsWrong to={to} />}
    </Card>
  );
}

/** Bills that are paid, each with the time it was sent and approved, and its receipts. */
export function PaidBills({ bills, token }: { bills: TenantBill[]; token: string }) {
  if (bills.length === 0) return null;
  return (
    <section aria-labelledby="paid-h" className="space-y-2">
      <h2 id="paid-h" className="text-lg font-bold text-ink">
        Paid bills
      </h2>
      {bills.map((b) => (
        <Card key={b.id} id={`b-${b.id}`} className="scroll-mt-20 space-y-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-base font-semibold">
              {billName(b, b.lines.find((l) => !l.cancelled)?.description)}
            </p>
            <BillPill state="paid" />
          </div>
          <Rows rows={billRows({ lines: b.lines, total: b.total, paid: 0 })} />
          <Approvals bill={b} token={token} />
        </Card>
      ))}
    </section>
  );
}

export function Approvals({ bill: b, token }: { bill: TenantBill; token: string }) {
  if (b.approved.length === 0) return null;
  return (
    <ul className="divide-y divide-line border-t border-line text-sm text-ink-muted">
      {b.approved.map((a) => (
        <li key={a.paymentId} className="flex items-center justify-between gap-2 pt-1">
          <span>
            Sent {whenIn(a.sentAt)}
            {a.approvedAt && (
              <span className="block">Approved by the owner {whenIn(a.approvedAt)}</span>
            )}
          </span>
          <Link
            href={`/t/${token}/receipt/${a.paymentId}`}
            className="flex min-h-tap shrink-0 items-center text-base font-semibold text-primary"
          >
            {b.approved.length > 1 ? `Receipt ${inr(a.amount)}` : 'Receipt'}
          </Link>
        </li>
      ))}
    </ul>
  );
}
