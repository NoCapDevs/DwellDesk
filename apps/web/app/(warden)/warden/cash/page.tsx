import type { Metadata } from 'next';
import { formatDate, formatINR, localDate, type Paise } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { WardenCashForm } from '@/components/WardenCashForm';
import { businessToday, loadBoard } from '@/lib/bed-board';
import { requireWarden } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { recordCash } from './actions';
import { methodLabel } from '@/lib/payment-label';

export const metadata: Metadata = { title: 'Cash' };

/** No totals for wardens (domain rule 2): only single entries they made. */
export default async function WardenCashPage() {
  const ctx = await requireWarden();
  if (!ctx.current) {
    return (
      <Card>
        <p className="text-base">You haven&apos;t been given a building yet. Ask your owner.</p>
      </Card>
    );
  }
  const supabase = await createClient();
  const today = businessToday();
  const [floors, { data: entries, error }] = await Promise.all([
    loadBoard(supabase, ctx.current.id),
    supabase
      .from('payments')
      .select('id, tenancy_id, amount, method, upi_ref, paid_on, status, reject_reason')
      .eq('property_id', ctx.current.id)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);
  if (error) throw error;

  const tenants: { tenancyId: string; label: string }[] = [];
  const names = new Map<string, string>();
  for (const f of floors)
    for (const r of f.rooms)
      for (const b of r.beds)
        if (b.tenancyId && b.tenantName) {
          tenants.push({
            tenancyId: b.tenancyId,
            label: `${b.tenantName} · Room ${r.name} ${b.label}`,
          });
          names.set(b.tenancyId, b.tenantName);
        }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-brand-900">Cash</h1>
        <p className="text-base text-ink-muted">
          Write down money a tenant gave you. The owner checks it.
        </p>
      </div>
      {tenants.length === 0 ? (
        <Card>
          <p className="text-base">Nobody stays here yet.</p>
        </Card>
      ) : (
        <Card>
          <WardenCashForm tenants={tenants} today={today} action={recordCash} />
        </Card>
      )}
      {entries.length > 0 && (
        <section aria-labelledby="mine-h" className="space-y-2">
          <h2 id="mine-h" className="text-lg font-bold text-brand-900">
            Your recent entries
          </h2>
          <Card className="p-3">
            <ul className="space-y-2">
              {entries.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate text-base font-semibold">
                      {names.get(e.tenancy_id) ?? 'Tenant'}
                    </span>
                    <span className="block text-sm text-ink-muted">
                      {formatINR(e.amount as Paise)} · {methodLabel(e.method, e.upi_ref)} ·{' '}
                      {formatDate(localDate(e.paid_on))}
                    </span>
                    {e.status === 'rejected' && e.reject_reason && (
                      <span className="block text-sm text-danger">{e.reject_reason}</span>
                    )}
                  </span>
                  <StatusPill
                    tone={
                      e.status === 'confirmed' ? 'good' : e.status === 'pending' ? 'warn' : 'bad'
                    }
                  >
                    {e.status === 'confirmed'
                      ? 'Confirmed'
                      : e.status === 'pending'
                        ? 'Waiting for OK'
                        : 'Not accepted'}
                  </StatusPill>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}
