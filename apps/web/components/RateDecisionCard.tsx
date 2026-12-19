'use client';

import { useTransition } from 'react';
import { formatDate } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, useToast } from '@dwelldesk/ui';
import type { ActionResult } from '@/lib/action';
import type { RateDecision } from '@/lib/rate-decisions';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Approve rate / Flag (V4 "rate" decision). */
export function RateDecisionCard({
  d,
  decide,
}: {
  d: RateDecision;
  decide: (id: string, approve: boolean) => Promise<ActionResult>;
}) {
  const [busy, start] = useTransition();
  const toast = useToast();
  const run = (approve: boolean) =>
    start(async () => {
      const r = await decide(d.id, approve);
      if (!r.ok) return toast(r.error.message, 'bad');
      toast(
        approve
          ? `Approved: ${d.name} pays ${rupees(d.offered)}`
          : `Flagged. ${d.askedBy} will be asked why. ${d.name}’s bills use your standard rent.`,
      );
    });
  return (
    <Card className="space-y-3">
      <div>
        <b className="block text-base">
          {d.askedBy} set a different rent for {d.name}
        </b>
        <span className="block text-sm text-ink-muted">
          Room {d.bed} · from {formatDate(d.joinDate, true)}
        </span>
      </div>
      <p className="text-base">
        <b className="font-display text-2xl">{rupees(d.offered)}</b>
        <span className="text-ink-muted">
          {d.standard
            ? ` instead of your standard ${rupees(d.standard)}`
            : ' (no standard rent set)'}
        </span>
      </p>
      <p className="text-sm text-ink-muted">
        They have moved in. Bills use your standard rent until you decide.
      </p>
      <div className="flex gap-2">
        <SecondaryButton disabled={busy} onClick={() => run(false)} className="min-h-12">
          Flag
        </SecondaryButton>
        <PrimaryButton disabled={busy} onClick={() => run(true)} className="flex-1">
          Approve rate
        </PrimaryButton>
      </div>
    </Card>
  );
}
