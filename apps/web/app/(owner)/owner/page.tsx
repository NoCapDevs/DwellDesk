import type { Metadata } from 'next';
import Link from 'next/link';
import { addDays, formatDate, formatINR, toParts, type Paise } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { countBeds, loadFloors } from '@/components/RoomList';
import { allBeds, countBoard } from '@/lib/bed-board-model';
import { businessToday, loadBoard } from '@/lib/bed-board';
import { findDueBills } from '@/lib/rent';
import { loadRentView } from '@/lib/rent-view';
import { requireOwner } from '@/lib/session';
import { loadResidentsWeek } from '@/lib/residents-week';
import { loadRateDecisions } from '@/lib/rate-decisions';
import { loadWaitingHandovers } from '@/lib/handovers';
import { loadPgWardens, OwnerWardens } from '@/components/OwnerWardens';
import { ResidentsWeekCard } from '@/components/ResidentsWeekCard';
import { askToConnect } from '@/lib/wa/links';
import { ConnectWhatsAppCard } from '@/components/ConnectWhatsAppCard';
import { loadUndeliveredAlerts } from '@/lib/wa/undelivered';
import { UndeliveredAlerts } from '@/components/UndeliveredAlerts';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Home' };

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

interface Step {
  done: boolean;
  title: string;
  hint: string;
  href: string;
}
interface Todo {
  title: string;
  hint: string;
  href: string;
  tone: 'bad' | 'warn' | 'attention' | 'neutral' | 'info';
  pill: string;
}

/** Collected this month as a share of collected + still owed. Colour is paired with words. */
function CollectionRing({
  collected,
  due,
  month,
}: {
  collected: Paise;
  due: Paise;
  month: string;
}) {
  const total = collected + due;
  const share = total === 0 ? 1 : collected / total;
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <Card className="flex items-center gap-4">
      <svg viewBox="0 0 100 100" className="h-24 w-24 shrink-0 -rotate-90" aria-hidden>
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="12"
          className="text-line"
        />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${c * share} ${c}`}
          className="text-primary"
        />
      </svg>
      <div>
        <p className="text-base text-ink-muted">Collected in {month}</p>
        <p className="num text-2xl font-bold text-ink">{formatINR(collected)}</p>
        <p className="text-base">
          {due > 0 ? (
            <>
              <span className="num font-semibold">{formatINR(due)}</span> still to collect
            </>
          ) : (
            'Nothing left to collect'
          )}
        </p>
      </div>
    </Card>
  );
}

/** Owner home (roadmap 1.18): what needs them today, and the month's collection. */
export default async function OwnerHome() {
  const ctx = await requireOwner();
  const supabase = await createClient();

  if (!ctx.current) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-ink">Get started</h1>
        <Link href="/owner/setup" className="block">
          <Card className="flex items-center justify-between gap-3">
            <div>
              <p className="font-heading text-base font-bold">Add your PG</p>
              <p className="text-base text-ink-muted">Name, city and your UPI ID</p>
            </div>
            <StatusPill tone="warn">To do</StatusPill>
          </Card>
        </Link>
      </div>
    );
  }

  const today = businessToday();
  const [
    { data: settings },
    floors,
    board,
    { count: staffCount },
    rent,
    due,
    { data: openComplaints },
    { data: notices },
    { data: applications },
    { data: dueIds },
  ] = await Promise.all([
    supabase
      .from('property_settings')
      .select('upi_id, billing_mode')
      .eq('property_id', ctx.current.id)
      .single(),
    loadFloors(supabase, ctx.current.id),
    loadBoard(supabase, ctx.current.id),
    supabase
      .from('memberships')
      .select('id', { count: 'exact', head: true })
      .eq('org_id', ctx.orgId)
      .eq('role', 'warden')
      .eq('status', 'active'),
    loadRentView(supabase, ctx.current.id, today, ctx.orgId),
    findDueBills(supabase, ctx.current.id, today),
    supabase
      .from('complaints')
      .select('created_at')
      .eq('property_id', ctx.current.id)
      .neq('status', 'fixed'),
    supabase
      .from('tenancies')
      .select('id')
      .eq('property_id', ctx.current.id)
      .not('notice_request_on', 'is', null)
      .is('move_out_date', null),
    supabase
      .from('tenancies')
      .select('id, id_documents(status)')
      .eq('property_id', ctx.current.id)
      .eq('status', 'pending'),
    supabase.rpc('id_deletion_due', { p_property_id: ctx.current.id }),
  ]);
  const [week, rates, { count: newEnquiries }, handovers, wardens, undelivered, askWhatsApp] =
    await Promise.all([
      loadResidentsWeek(supabase, ctx.current.id),
      loadRateDecisions(supabase, ctx.current.id, ctx.userId),
      supabase
        .from('enquiries')
        .select('id', { count: 'exact', head: true })
        .eq('property_id', ctx.current.id)
        .eq('status', 'new'),
      loadWaitingHandovers(supabase, ctx.current.id),
      loadPgWardens(supabase, ctx.orgId, ctx.current.id),
      loadUndeliveredAlerts(supabase, ctx.current.id, 'owner'),
      askToConnect(supabase, ctx.current.id),
    ]);
  const { rooms, beds } = countBeds(floors);
  const counts = countBoard(board);
  // Opening beds (1.10): a last day is set and nobody is booked after.
  const opening = board
    .flatMap((f) => f.rooms.flatMap((r) => r.beds.map((b) => ({ ...b, room: r.name }))))
    .filter((b) => b.status === 'on_notice' && b.leavingOn && !b.nextTenancyId)
    .sort((a, b) => (a.leavingOn! < b.leavingOn! ? -1 : 1));
  const joiningSoon = allBeds(board).filter(
    (b) => b.status === 'reserved' && b.joiningOn && b.joiningOn <= addDays(today, 7),
  ).length;

  const steps: Step[] = [
    {
      done: Boolean(settings?.upi_id && settings.billing_mode),
      title: 'Set up rent collection',
      hint: 'Your UPI ID and how rent months work',
      href: '/owner/setup',
    },
    {
      done: beds > 0,
      title: 'Add rooms and beds',
      hint: 'A whole floor at once',
      href: '/owner/beds',
    },
    {
      done: counts.occupied + counts.joining > 0,
      title: 'Add your residents',
      hint: 'Share the residents’ link',
      href: '/owner/residents',
    },
    {
      done: (staffCount ?? 0) > 0,
      title: 'Add your warden',
      hint: 'Optional',
      href: '/owner/staff',
    },
  ];
  const setupLeft = steps.filter((s, i) => !s.done && i < 3);

  const todos: Todo[] = [];
  const toApprove = (applications ?? []).filter((a) =>
    a.id_documents.some((d) => d.status === 'uploaded'),
  ).length;
  if (toApprove > 0) {
    todos.push({
      title: `${toApprove} new ${toApprove === 1 ? 'resident' : 'residents'} to approve`,
      hint: 'Check their ID and confirm the bed',
      href: '/owner/approvals',
      tone: 'attention',
      pill: 'Approve',
    });
  }
  for (const d of rates.filter((x) => !x.flagged)) {
    const rent = `₹${d.offered.toLocaleString('en-IN')}`;
    todos.push({
      title: `Approve ${d.name}, Room ${d.bed}`,
      hint:
        d.standard === d.offered
          ? `New resident · ${rent}, your standard rent`
          : `New resident · ${rent}${d.standard ? ` (standard ₹${d.standard.toLocaleString('en-IN')})` : ''}`,
      href: '/owner/approvals',
      tone: 'attention',
      pill: 'Decide',
    });
  }
  if (rent.pending.length > 0) {
    todos.push({
      title: `${rent.pending.length} ${rent.pending.length === 1 ? 'payment' : 'payments'} to check`,
      hint: 'Waiting for your OK',
      href: '/owner/rent',
      tone: 'attention',
      pill: 'Check',
    });
  }
  const late = rent.tenants.filter((t) => t.due > 0 && t.oldestDue && t.oldestDue < today);
  if (late.length > 0) {
    todos.push({
      title: `${late.length} ${late.length === 1 ? 'resident is' : 'residents are'} late`,
      hint: `${formatINR(rent.overdue)} overdue · remind them on WhatsApp`,
      href: '/owner/rent',
      tone: 'bad',
      pill: 'Late',
    });
  }
  if (notices && notices.length > 0) {
    todos.push({
      title: `${notices.length} ${notices.length === 1 ? 'notice' : 'notices'} to confirm`,
      hint: 'A resident wants to leave',
      href: `/owner/beds/move-out/${notices[0]!.id}`,
      tone: 'warn',
      pill: 'Notice',
    });
  }
  const twoDaysAgo = Date.now() - 48 * 3_600_000;
  const oldComplaints = (openComplaints ?? []).filter(
    (c) => Date.parse(c.created_at) < twoDaysAgo,
  ).length;
  if (oldComplaints > 0) {
    todos.push({
      title: `${oldComplaints} ${oldComplaints === 1 ? 'complaint' : 'complaints'} open over 2 days`,
      hint: 'Check with your warden',
      href: '/owner/complaints',
      tone: 'bad',
      pill: 'Late',
    });
  }
  if (due.ready && due.bills.length > 0) {
    todos.push({
      title: `${due.bills.length} ${due.bills.length === 1 ? 'bill' : 'bills'} ready to create`,
      hint: 'Next month’s rent',
      href: '/owner/rent',
      tone: 'warn',
      pill: 'Bills',
    });
  }
  for (const h of handovers) {
    const waiting = h.rows.filter((r) => r.status === 'pending');
    todos.push({
      title: `Cash from ${h.by}: ${formatINR(waiting.reduce((sum, r) => sum + r.amount, 0) as Paise)}`,
      hint: `${waiting.length} ${waiting.length === 1 ? 'payment' : 'payments'} to confirm`,
      href: '/owner/rent#handovers',
      tone: 'warn',
      pill: 'Cash',
    });
  }
  if (newEnquiries) {
    todos.push({
      title: `${newEnquiries} new ${newEnquiries === 1 ? 'enquiry' : 'enquiries'}`,
      hint: 'Call them to fix a visit',
      href: '/owner/enquiries',
      tone: 'info',
      pill: 'Enquiry',
    });
  }
  if (joiningSoon > 0) {
    todos.push({
      title: `${joiningSoon} joining this week`,
      hint: 'Get the beds ready',
      href: '/owner/beds',
      tone: 'info',
      pill: 'Joining',
    });
  }
  if (counts.empty > 0 && beds > 0) {
    todos.push({
      title: `${counts.empty} empty ${counts.empty === 1 ? 'bed' : 'beds'}`,
      hint: `${counts.occupied} of ${beds} beds filled`,
      href: '/owner/beds',
      tone: 'neutral',
      pill: 'Empty',
    });
  }

  const oldIds = dueIds?.length ?? 0;
  if (oldIds > 0) {
    todos.push({
      title: `${oldIds} old ID ${oldIds === 1 ? 'photo' : 'photos'} to delete`,
      hint: 'Residents who left or never joined',
      href: '/owner/privacy',
      tone: 'neutral',
      pill: 'Privacy',
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-ink">Today</h1>
        <p className="text-base text-ink-muted">
          {rooms} rooms · {beds} beds
        </p>
      </div>

      <UndeliveredAlerts alerts={undelivered} />
      {askWhatsApp && <ConnectWhatsAppCard href="/owner/whatsapp" pgName={ctx.current.name} />}

      {week && !week.locked && (
        <ResidentsWeekCard week={week} pgName={ctx.current.name} href="/owner/residents" />
      )}

      {setupLeft.length > 0 && (
        <section aria-labelledby="setup-h" className="space-y-2">
          <h2 id="setup-h" className="text-lg font-bold text-ink">
            Finish setting up
          </h2>
          <ul className="space-y-2">
            {steps.map((s) => (
              <li key={s.title}>
                <Link href={s.href} className="block">
                  <Card className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="font-heading text-base font-bold">{s.title}</p>
                      <p className="truncate text-base text-ink-muted">{s.hint}</p>
                    </div>
                    <StatusPill tone={s.done ? 'good' : 'warn'}>
                      {s.done ? 'Done' : 'To do'}
                    </StatusPill>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="todo-h" className="space-y-2">
        <h2 id="todo-h" className="text-lg font-bold text-ink">
          Needs your decision
        </h2>
        {todos.length === 0 ? (
          <Card>
            <p className="text-base">All done for today.</p>
          </Card>
        ) : (
          <ul className="space-y-2">
            {todos.map((t) => (
              <li key={t.title}>
                <Link href={t.href} className="block">
                  <Card className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="font-heading text-base font-bold">{t.title}</p>
                      <p className="text-base text-ink-muted">{t.hint}</p>
                    </div>
                    <StatusPill tone={t.tone}>{t.pill}</StatusPill>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {counts.occupied > 0 && (
        <CollectionRing
          collected={rent.collectedThisMonth}
          due={rent.totalDue}
          month={MONTHS[toParts(today).month - 1]!}
        />
      )}

      {opening.length > 0 && (
        <section aria-labelledby="opening-h" className="space-y-2">
          <h2 id="opening-h" className="text-lg font-bold text-ink">
            Opening beds
          </h2>
          <ul className="space-y-2">
            {opening.slice(0, 3).map((b) => (
              <li key={b.id}>
                <Link href={`/owner/fill/${b.id}`} className="block">
                  <Card className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="font-heading text-base font-bold">
                        Room {b.room} · {b.label}
                      </p>
                      <p className="text-base text-ink-muted">
                        Free from {formatDate(addDays(b.leavingOn!, 1))}
                      </p>
                    </div>
                    <StatusPill tone="warn">Fill this bed</StatusPill>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
          {opening.length > 3 && (
            <Link
              href="/owner/beds"
              className="block min-h-tap text-base font-semibold text-primary"
            >
              {opening.length - 3} more on Rooms →
            </Link>
          )}
        </section>
      )}

      <OwnerWardens wardens={wardens} />
      <Link
        href="/owner/complaints"
        className="block min-h-tap text-center text-base font-semibold text-primary"
      >
        Complaints ({(openComplaints ?? []).length} open) →
      </Link>
    </div>
  );
}
