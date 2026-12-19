import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Card } from '@dwelldesk/ui';
import { requireOwner } from '@/lib/session';
import { SetupShell } from '../SetupShell';

export const metadata: Metadata = { title: 'Live' };

/** Straight after Go live: what to do first. The residents' link arrives with roadmap 1.6. */
export default async function LivePage() {
  const ctx = await requireOwner();
  const pg = ctx.current;
  if (!pg) redirect('/setup?new=1');
  if (!pg.live) redirect('/setup');

  return (
    <SetupShell label={pg.name} canCancel>
      <div className="space-y-5">
        <Card className="flex flex-col items-center gap-2 px-5 py-8 text-center">
          <span className="rounded-full bg-ok-tint px-3 py-1 text-sm font-bold text-ok">Live</span>
          <h1 className="text-[1.75rem] font-bold leading-tight">{pg.name} is live</h1>
          <p className="text-base text-ink-muted">
            Now bring your residents in. They do the typing; you just check.
          </p>
        </Card>
        <Card className="space-y-2">
          <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">Next</p>
          <h2 className="text-lg font-bold">Your rooms are ready</h2>
          <p className="text-base text-ink-muted">
            Every bed starts empty. Open Rooms to see the board by floor, and Staff to add or change
            wardens.
          </p>
        </Card>
        <Link
          href="/owner"
          className="flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover"
        >
          Go to my dashboard
        </Link>
      </div>
    </SetupShell>
  );
}
