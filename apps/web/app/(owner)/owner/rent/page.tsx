import type { Metadata } from 'next';
import Link from 'next/link';
import { formatINR, type Paise } from '@dwelldesk/core';
import { Card } from '@dwelldesk/ui';
import { MoneyBar, Rows } from '@/components/RentBits';
import {
  CreateBills,
  EarlierCard,
  ResidentsMoney,
  type BillsPreview,
  type MoneyRow,
} from '@/components/RentMoney';
import { MonthFigures } from '@/components/RentRequests';
import { RemindButton } from '@/components/Reminders';
import { businessToday } from '@/lib/bed-board';
import { monthName } from '@/lib/month';
import { loadPlaces } from '@/lib/places';
import { findDueBills } from '@/lib/rent';
import { loadRentDesk } from '@/lib/rent-desk';
import { loadRentFacts } from '@/lib/rent-facts';
import { lateText } from '@/lib/rent-owed';
import { loadEarlierPayments } from '@/lib/rent-view';
import { firstName, inr } from '@/lib/rent-words';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { createBills, decidePayment, prepareReminders } from './actions';

export const metadata: Metadata = { title: 'Rent' };

/** The month's money: what is billed, collected, to approve and not paid, and who. */
export default async function OwnerRentPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const [{ month }, ctx] = await Promise.all([searchParams, requireOwner()]);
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
  const wanted = /^20\d\d-(0[1-9]|1[0-2])$/.test(month ?? '') ? `${month}-01` : undefined;
  const [desk, facts, due, earlier, places] = await Promise.all([
    loadRentDesk(supabase, ctx.current.id, wanted),
    loadRentFacts(supabase, ctx.current.id),
    findDueBills(supabase, ctx.current.id, today),
    loadEarlierPayments(supabase, ctx.current.id),
    loadPlaces(supabase, ctx.current.id),
  ]);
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

  const states = new Map(desk.residents.map((r) => [r.tenancy_id, r.state]));
  const rows = facts.people
    // Someone who joins later, or left with everything paid, has nothing here.
    .filter((p) => places.has(p.id) || p.due + p.waiting + p.advance > 0)
    .map((p): MoneyRow => ({
      tenancyId: p.id,
      name: p.name,
      place: places.get(p.id)?.place ?? 'Moved out',
      due: p.due,
      waiting: p.waiting,
      advance: p.advance,
      late: p.oldest_due && p.oldest_due < today ? lateText(p.oldest_due, today) : null,
      state: states.get(p.id) ?? null,
    }))
    .sort((a, b) => b.due - a.due || a.name.localeCompare(b.name));
  const owing = rows.filter((r) => r.due > 0);
  const names = new Map(facts.people.map((p) => [p.id, p.name]));
  const m = desk.month;
  const past = desk.months.filter((x) => x.from !== m.from);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink">Rent</h1>

      <Card className="space-y-3">
        <div>
          <h2 className="text-base text-ink-muted">
            {monthName(m.from)} {m.from.slice(0, 4)} · {m.people}{' '}
            {m.people === 1 ? 'resident' : 'residents'}
          </h2>
          <p className="num text-3xl font-bold text-ink">{inr(m.billed)}</p>
        </div>
        <MoneyBar {...m} />
        <MonthFigures month={m} />
        <p className="text-sm text-ink-muted">All bills of the month, without deposits.</p>
        {m.collected > 0 && (
          <div className="border-t border-line pt-2">
            <Rows
              label="How it was paid"
              rows={[
                ['Online', inr(m.online)],
                ['Cash', inr(m.cash)],
              ]}
            />
          </div>
        )}
        {wanted && (
          <Link
            href="/owner/rent"
            className="flex min-h-tap items-center text-base font-semibold text-primary"
          >
            ← This month
          </Link>
        )}
      </Card>

      {facts.late > 0 && (
        <p className="text-base">
          <b className="num text-danger">{inr(facts.late)}</b> is late, from {facts.late_people}{' '}
          {facts.late_people === 1 ? 'resident' : 'residents'}.
        </p>
      )}

      <CreateBills preview={preview} action={createBills} />

      {earlier.length > 0 && (
        <section id="earlier" aria-labelledby="earlier-h" className="scroll-mt-20 space-y-2">
          <h2 id="earlier-h" className="text-lg font-bold text-ink">
            Earlier entries
          </h2>
          <p className="text-base text-ink-muted">
            Sent before screenshots. Approve each one once you have found the money.
          </p>
          {earlier.map((p) => (
            <EarlierCard
              key={p.id}
              payment={{
                ...p,
                name: names.get(p.tenancyId) ?? 'Resident',
                place: places.get(p.tenancyId)?.place ?? 'Moved out',
              }}
              action={decidePayment}
            />
          ))}
        </section>
      )}

      <ResidentsMoney rows={rows} />
      {owing.length > 0 && (
        <RemindButton
          tenancyIds={owing.map((t) => t.tenancyId)}
          prepare={prepareReminders}
          label={`Remind all ${owing.length} on WhatsApp`}
        />
      )}

      {facts.cash.length > 0 && (
        <section aria-labelledby="warden-cash-h">
          <Card className="space-y-1 p-3">
            <h2 id="warden-cash-h" className="text-base font-bold text-ink">
              Cash with warden
            </h2>
            {facts.cash.map((w) => (
              <p key={w.id} className="flex justify-between gap-2 text-base">
                <span>
                  {w.name ? firstName(w.name) : 'Warden'} · {w.count}{' '}
                  {w.count === 1 ? 'entry' : 'entries'}
                </span>
                <span className="num font-bold">{formatINR(w.amount)}</span>
              </p>
            ))}
            <p className="text-sm text-ink-muted">Recorded by them, not approved by you yet.</p>
          </Card>
        </section>
      )}

      {past.length > 0 && (
        <section aria-labelledby="months-h" className="space-y-2">
          <h2 id="months-h" className="text-lg font-bold text-ink">
            Other months
          </h2>
          <Card className="p-2">
            <ul className="divide-y divide-line">
              {past.map((x) => (
                <li key={x.from}>
                  <Link
                    href={`/owner/rent?month=${x.from.slice(0, 7)}`}
                    className="block space-y-1 rounded-xl px-2 py-2 hover:bg-ground"
                  >
                    <span className="flex justify-between gap-2 text-base font-semibold">
                      <span>
                        {monthName(x.from)} {x.from.slice(0, 4)}
                      </span>
                      <span className="num">
                        {inr(x.collected)} of {inr(x.billed)}
                      </span>
                    </span>
                    <MoneyBar {...x} />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}
