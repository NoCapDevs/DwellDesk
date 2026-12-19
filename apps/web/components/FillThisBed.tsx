'use client';

import { useEffect, useState, useTransition } from 'react';
import { formatDate, formatINR, localDate, type Paise } from '@dwelldesk/core';
import { Card, SecondaryButton, StatusPill, useToast } from '@dwelldesk/ui';
import type { ActionResult } from '@/lib/action';
import { sharing, showPhone } from '@/lib/enquiries';
import { REWARDS, type OpeningBed } from '@/lib/fill-bed';

const pill =
  'flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong bg-surface px-4 text-base font-semibold has-checked:border-ink has-checked:bg-ink has-checked:text-white';

const rewardLabel = (r: number) => (r === 0 ? 'No reward' : `${formatINR(r as Paise)} off`);

/** Fill this bed (roadmap 1.10): message opted-in enquiries, ask residents for a referral. */
export function FillThisBed({
  bedId,
  view,
  pgName,
  deskToken,
  alert,
  ask,
}: {
  bedId: string;
  view: OpeningBed;
  pgName: string;
  deskToken: string;
  alert: (bedId: string, enquiryId: string) => Promise<ActionResult>;
  ask: (bedId: string, reward: number) => Promise<ActionResult>;
}) {
  const [desk, setDesk] = useState('');
  useEffect(() => setDesk(`${window.location.origin}/e/${deskToken}`), [deskToken]);
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [reward, setReward] = useState<number>(100_000);
  const [, start] = useTransition();
  const toast = useToast();

  const opens = formatDate(localDate(view.opens_on));
  const kind = sharing(view.beds);
  const rent = view.rent ? `, ${formatINR(view.rent as Paise)}/month` : '';
  const alertText = (name: string) =>
    `Hi ${name.split(/\s+/)[0]}! A ${kind} opens at ${pgName} on ${opens}${rent}. Want to see it? Reply here, or see the rooms: ${desk}`;
  const referral =
    `A ${kind} opens at ${pgName} on ${opens}. Know someone looking for a room? Send them ${desk}` +
    (reward > 0
      ? `. If they move in, you get ${formatINR(reward as Paise)} off next month’s rent.`
      : '.');

  const logAsk = () =>
    start(async () => {
      const r = await ask(bedId, reward);
      if (!r.ok) toast(r.error.message);
    });

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
          Fill this bed
        </p>
        <h1 className="text-2xl font-bold text-ink">
          Room {view.room} · {view.bed}
        </h1>
        <p className="text-base text-ink-muted">
          {kind} · free from {opens}
          {rent}
        </p>
      </div>

      <section aria-labelledby="alerts-h" className="space-y-2">
        <h2 id="alerts-h" className="text-lg font-bold">
          People who asked for bed alerts
        </h2>
        {view.matches.length === 0 ? (
          <Card>
            <p className="text-base">
              Nobody waiting for a {kind} yet. The desk QR collects them; ask your residents below.
            </p>
          </Card>
        ) : (
          view.matches.map((m) => {
            const done = sent[m.id] || m.sent_at !== null;
            return (
              <Card key={m.id} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="text-base font-bold">{m.name}</p>
                  <p className="text-base text-ink-muted">
                    {showPhone(m.phone)} · {m.beds ? sharing(m.beds) : 'Any room'}
                  </p>
                </div>
                {done ? (
                  <StatusPill tone="good">Sent</StatusPill>
                ) : (
                  <a
                    href={`https://wa.me/${m.phone.replace('+', '')}?text=${encodeURIComponent(alertText(m.name))}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`WhatsApp ${m.name}`}
                    onClick={() => {
                      setSent((s) => ({ ...s, [m.id]: true }));
                      start(async () => {
                        const r = await alert(bedId, m.id);
                        if (!r.ok) {
                          setSent((s) => ({ ...s, [m.id]: false }));
                          toast(r.error.message);
                        }
                      });
                    }}
                    className="flex min-h-12 shrink-0 items-center rounded-md bg-primary px-4 text-base font-semibold text-white"
                  >
                    WhatsApp
                  </a>
                )}
              </Card>
            );
          })
        )}
      </section>

      <section aria-labelledby="ask-h" className="space-y-3">
        <h2 id="ask-h" className="text-lg font-bold">
          Ask your residents
        </h2>
        <fieldset>
          <legend className="mb-2 text-base font-semibold">Reward if their friend moves in</legend>
          <div className="flex flex-wrap gap-2">
            {REWARDS.map((r) => (
              <label key={r} className={pill}>
                <input
                  type="radio"
                  name="reward"
                  value={r}
                  checked={reward === r}
                  onChange={() => setReward(r)}
                  className="sr-only"
                />
                {rewardLabel(r)}
              </label>
            ))}
          </div>
        </fieldset>
        <Card className="bg-ground">
          <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
            Message for your residents’ group
          </p>
          <p className="mt-1.5 text-base [overflow-wrap:anywhere]" data-testid="referral-message">
            “{referral}”
          </p>
        </Card>
        <div className="grid grid-cols-2 gap-2">
          <SecondaryButton
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(referral);
              toast('Message copied');
              logAsk();
            }}
          >
            Copy
          </SecondaryButton>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(referral)}`}
            target="_blank"
            rel="noreferrer"
            onClick={logAsk}
            className="flex min-h-12 items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white"
          >
            Share on WhatsApp
          </a>
        </div>
        {view.asks.length > 0 && (
          <p className="text-base text-ink-muted">
            Asked {view.asks.length === 1 ? 'once' : `${view.asks.length} times`}, last on{' '}
            {formatDate(localDate(view.asks[0]!.asked_at.slice(0, 10)))} (
            {rewardLabel(view.asks[0]!.reward)}).
          </p>
        )}
      </section>
    </div>
  );
}
