'use client';

import Link from 'next/link';
import { useTransition } from 'react';
import { formatDate } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, StatusPill, useToast } from '@dwelldesk/ui';
import type { ActionResult } from '@/lib/action';
import type { RateDecision } from '@/lib/rate-decisions';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Approve or flag someone who joined through a link. */
export function RateDecisionCard({
  d,
  decide,
}: {
  d: RateDecision;
  decide: (id: string, approve: boolean) => Promise<ActionResult>;
}) {
  const [busy, start] = useTransition();
  const toast = useToast();
  const standard = d.standard === d.offered;
  const run = (approve: boolean) =>
    start(async () => {
      const r = await decide(d.id, approve);
      if (!r.ok) return toast(r.error.message, 'bad');
      toast(
        approve
          ? `Approved: ${d.name}${standard ? '' : ` pays ${rupees(d.offered)}`}`
          : `Flagged. ${d.askedBy ? `Speak to ${d.askedBy} about ${d.name}.` : `${d.name} is not approved.`}`,
      );
    });
  return (
    <div role="group" aria-label={d.name}>
      <Card className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <b className="block text-base">
              {standard || !d.askedBy ? d.name : `${d.askedBy} set a different rent for ${d.name}`}
            </b>
            <span className="block text-sm text-ink-muted">
              Room {d.bed} · from {formatDate(d.joinDate, true)}
              {standard && d.askedBy ? ` · link from ${d.askedBy}` : ''}
            </span>
          </div>
          {d.flagged && <StatusPill tone="warn">Flagged</StatusPill>}
        </div>
        <p className="text-base">
          <b className="font-display text-2xl">{rupees(d.offered)}</b>
          <span className="text-ink-muted">
            {standard
              ? ' a month, your standard rent'
              : d.standard
                ? ` instead of your standard ${rupees(d.standard)}`
                : ' (no standard rent set)'}
          </span>
        </p>
        {!standard && d.standard !== null && (
          <p className="text-sm text-ink-muted">Bills use your standard rent until you approve.</p>
        )}
        <Link
          href={`/owner/approvals/${d.tenancyId}`}
          className="flex min-h-tap items-center text-base font-semibold text-primary"
        >
          See their details and ID →
        </Link>
        <div className="flex gap-2">
          {!d.flagged && (
            <SecondaryButton disabled={busy} onClick={() => run(false)} className="min-h-12">
              Flag
            </SecondaryButton>
          )}
          <PrimaryButton disabled={busy} onClick={() => run(true)} className="flex-1">
            Approve
          </PrimaryButton>
        </div>
      </Card>
    </div>
  );
}
