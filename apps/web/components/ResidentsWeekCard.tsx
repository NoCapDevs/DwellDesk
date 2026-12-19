import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { weekStats, type ResidentsWeek } from '@/lib/residents-week';
import { ProgressBar } from './ResidentsWeek';

/** Owner home and warden Today while the residents' week is open (V4 "joiningCard"). */
export function ResidentsWeekCard({
  week,
  pgName,
  href,
}: {
  week: ResidentsWeek;
  pgName: string;
  href: string;
}) {
  const s = weekStats(week);
  return (
    <Card className="space-y-3">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
          Moving {pgName} to DwellDesk
        </p>
        <h2 className="text-lg font-bold">Existing residents</h2>
      </div>
      <p className="font-display text-3xl font-bold">
        {s.confirmed}
        <span className="text-lg text-ink-muted"> / {s.total - s.empty} beds confirmed</span>
      </p>
      <ProgressBar week={week} />
      <Link
        href={href}
        className="flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover"
      >
        {s.waiting ? `Check ${s.waiting} waiting` : 'Open the list'}
      </Link>
    </Card>
  );
}
