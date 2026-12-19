'use client';

import { useTransition } from 'react';
import { formatDate, formatINR, localDate, type Paise } from '@dwelldesk/core';
import { Card, PrimaryButton, useToast } from '@dwelldesk/ui';
import type { ActionResult } from '@/lib/action';
import type { Handover } from '@/lib/handovers';

/** Owner: cash a warden handed over, confirmed in one tap (roadmap 1.13). */
export function HandoverCards({
  handovers,
  names,
  confirm,
}: {
  handovers: Handover[];
  names: Record<string, string>;
  confirm: (id: string) => Promise<ActionResult<string>>;
}) {
  const [pending, start] = useTransition();
  const toast = useToast();
  if (handovers.length === 0) return null;
  return (
    <section id="handovers" aria-labelledby="handovers-h" className="space-y-2">
      <h2 id="handovers-h" className="text-lg font-bold text-ink">
        Cash handed over
      </h2>
      {handovers.map((h) => {
        const waiting = h.rows.filter((r) => r.status === 'pending');
        const total = waiting.reduce((s, r) => s + r.amount, 0);
        return (
          <div key={h.id} role="group" aria-label={`Cash from ${h.by}`}>
            <Card className="space-y-3">
              <div>
                <p className="text-base font-bold">
                  Cash from {h.by}: <span className="num">{formatINR(total as Paise)}</span>
                </p>
                <p className="text-base text-ink-muted">
                  {waiting.length} {waiting.length === 1 ? 'payment' : 'payments'} · handed over{' '}
                  {formatDate(localDate(h.handedOn))}
                  {h.note ? ` · ${h.note}` : ''}
                </p>
              </div>
              <ul className="text-base">
                {waiting.map((r) => (
                  <li key={r.tenancyId} className="flex justify-between gap-2">
                    <span>{names[r.tenancyId] ?? 'Resident'}</span>
                    <span className="num">{formatINR(r.amount as Paise)}</span>
                  </li>
                ))}
              </ul>
              <PrimaryButton
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await confirm(h.id);
                    toast(r.ok ? r.data : r.error.message);
                  })
                }
              >
                Confirm all · {formatINR(total as Paise)}
              </PrimaryButton>
              <p className="text-sm text-ink-muted">
                Something missing? Reject that one under Waiting for OK below.
              </p>
            </Card>
          </div>
        );
      })}
    </section>
  );
}
