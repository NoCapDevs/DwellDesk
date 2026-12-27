import type { Metadata } from 'next';
import Link from 'next/link';
import { addDays } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { allBeds, countBoard } from '@/lib/bed-board-model';
import { businessToday, loadBoard } from '@/lib/bed-board';
import { loadWardenDesk } from '@/lib/rent-desk';
import { loadRentOwed } from '@/lib/rent-owed';
import { requireWarden } from '@/lib/session';
import { loadResidentsWeek } from '@/lib/residents-week';
import { ResidentsWeekCard } from '@/components/ResidentsWeekCard';
import { askToConnect } from '@/lib/wa/links';
import { ConnectWhatsAppCard } from '@/components/ConnectWhatsAppCard';
import { loadUndeliveredAlerts } from '@/lib/wa/undelivered';
import { UndeliveredAlerts } from '@/components/UndeliveredAlerts';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Today' };

interface Todo {
  title: string;
  hint: string;
  href: string;
  tone: 'bad' | 'warn' | 'attention' | 'neutral' | 'info';
  pill: string;
}

// Warden home: few screens, big buttons. No money totals here, ever.
export default async function WardenHome() {
  const ctx = await requireWarden();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">You haven&apos;t been given a PG yet. Ask your owner.</p>
      </Card>
    );
  }
  const supabase = await createClient();
  const today = businessToday();
  const [board, { data: complaints }, desk, owed] = await Promise.all([
    loadBoard(supabase, ctx.current.id),
    supabase
      .from('complaints')
      .select('status, created_at')
      .eq('property_id', ctx.current.id)
      .neq('status', 'fixed'),
    loadWardenDesk(supabase, ctx.current.id),
    loadRentOwed(supabase, ctx.current.id),
  ]);
  const counts = countBoard(board);
  const beds = allBeds(board);
  const week = addDays(today, 7);
  const joining = beds.filter(
    (b) => b.status === 'reserved' && b.joiningOn && b.joiningOn <= week,
  ).length;
  const leaving = beds.filter(
    (b) => b.status === 'on_notice' && b.leavingOn && b.leavingOn <= week,
  ).length;
  const open = complaints ?? [];
  const old = open.filter((c) => Date.parse(c.created_at) < Date.now() - 48 * 3_600_000).length;

  const flags = desk.bills.filter((b) => b.flag && b.flag.reply === null).length;
  const claims = desk.bills.filter((b) => b.claimed && b.cash === 0 && !b.flag).length;

  const todos: Todo[] = [];
  if (flags > 0) {
    todos.push({
      title: `${flags} flagged ${flags === 1 ? 'payment' : 'payments'}`,
      hint: 'Speak to the resident and reply to the owner',
      href: '/warden/cash#flags',
      tone: 'bad',
      pill: 'Flagged',
    });
  }
  if (claims > 0) {
    todos.push({
      title: claims === 1 ? 'Did you get this cash?' : `Did you get cash from ${claims} residents?`,
      hint: 'They say they paid you',
      href: '/warden/cash#claims',
      tone: 'attention',
      pill: 'Check',
    });
  }
  if (open.length > 0) {
    todos.push({
      title: `${open.length} open ${open.length === 1 ? 'complaint' : 'complaints'}`,
      hint: old > 0 ? `${old} open over 2 days` : 'Oldest first',
      href: '/warden/complaints',
      tone: old > 0 ? 'bad' : 'warn',
      pill: old > 0 ? 'Late' : 'Open',
    });
  }
  if (owed.length > 0) {
    const late = owed.filter((o) => o.oldestDue && o.oldestDue < today).length;
    todos.push({
      title: `${owed.length} ${owed.length === 1 ? 'resident owes' : 'residents owe'} rent`,
      hint: late > 0 ? `${late} late` : 'See who and how much',
      href: '/warden/rent',
      tone: late > 0 ? 'bad' : 'warn',
      pill: late > 0 ? 'Late' : 'Due',
    });
  }
  if (joining > 0) {
    todos.push({
      title: `${joining} joining this week`,
      hint: 'Get the beds ready',
      href: '/warden/beds',
      tone: 'info',
      pill: 'Joining',
    });
  }
  if (leaving > 0) {
    todos.push({
      title: `${leaving} leaving this week`,
      hint: 'Check the room on their last day',
      href: '/warden/beds',
      tone: 'warn',
      pill: 'Leaving',
    });
  }
  if (desk.holding.length > 0) {
    todos.push({
      title: `Cash from ${desk.holding.length} ${desk.holding.length === 1 ? 'resident' : 'residents'} to hand over`,
      hint: 'The owner approves it once they have it',
      href: '/warden/cash#holding',
      tone: 'info',
      pill: 'Cash',
    });
  }

  const [residentsWeek, undelivered, askWhatsApp] = await Promise.all([
    loadResidentsWeek(supabase, ctx.current.id),
    loadUndeliveredAlerts(supabase, ctx.current.id, 'warden'),
    askToConnect(supabase, ctx.current.id),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-ink">Today</h1>
        <p className="text-base text-ink-muted">
          {ctx.current.name} · {counts.occupied} of {beds.length} beds filled
        </p>
      </div>
      <UndeliveredAlerts alerts={undelivered} />
      {askWhatsApp && <ConnectWhatsAppCard href="/warden/whatsapp" pgName={ctx.current.name} />}
      {residentsWeek && !residentsWeek.locked && (
        <ResidentsWeekCard
          week={residentsWeek}
          pgName={ctx.current.name}
          href="/warden/residents"
        />
      )}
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
    </div>
  );
}
