import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import type { UndeliveredAlert } from '@/lib/wa/undelivered';

/** Alerts that didn't reach this person's WhatsApp, so none is missed. */
export function UndeliveredAlerts({ alerts }: { alerts: UndeliveredAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <section aria-labelledby="undelivered-h">
      <Card className="space-y-2">
        <h2 id="undelivered-h" className="text-lg font-bold text-ink">
          {alerts.length} {alerts.length === 1 ? 'alert' : 'alerts'} didn’t reach your WhatsApp
        </h2>
        <ul className="divide-y divide-line">
          {alerts.map((a) => (
            <li key={a.id}>
              <Link href={a.href} className="block min-h-12 py-2">
                <span className="block text-base font-semibold text-ink underline">{a.title}</span>
                <span className="block text-base text-ink-muted">{a.reason}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
