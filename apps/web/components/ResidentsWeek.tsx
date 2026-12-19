'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { formatPhone } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, StatusPill, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { idTypeLabel } from '@/lib/joining';
import { groupMessage, reminderMessage, whatsappShare } from '@/lib/residents';
import {
  addResident,
  confirmClaim,
  lockResidents,
  markEmpty,
  rejectClaim,
  reopenClaim,
} from '@/lib/residents-staff-actions';
import {
  weekStats,
  type ResidentsWeek as Week,
  type WeekBed,
  type WeekClaim,
} from '@/lib/residents-week';

type State = ActionResult | null;

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const safePhone = (p: string) => {
  try {
    return formatPhone(p);
  } catch {
    return p;
  }
};

export function ProgressBar({ week }: { week: Week }) {
  const s = weekStats(week);
  const w = (n: number) => `${(n / Math.max(1, s.total)) * 100}%`;
  return (
    <div className="space-y-2">
      <div
        className="flex h-2.5 overflow-hidden rounded-full bg-surface-2"
        role="img"
        aria-label={`${s.confirmed} of ${s.total - s.empty} beds confirmed`}
      >
        <span style={{ width: w(s.confirmed) }} className="bg-mint" />
        <span style={{ width: w(s.waiting) }} className="bg-mustard" />
        <span style={{ width: w(s.notFilled) }} className="bg-line-strong" />
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted">
        <span>
          <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-mint" />
          {s.confirmed} confirmed
        </span>
        <span>
          <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-mustard" />
          {s.waiting} waiting for you
        </span>
        <span>
          <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-line-strong" />
          {s.notFilled} not filled yet
        </span>
        {s.empty > 0 && <span>{s.empty} empty</span>}
      </p>
    </div>
  );
}

function useLink(token: string) {
  const [url, setUrl] = useState(`/r/${token}`);
  useEffect(() => setUrl(`${window.location.origin}/r/${token}`), [token]);
  return url;
}

const closesOn = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/** Copy, WhatsApp and poster for the residents' link. */
export function ShareLink({ week, pgName }: { week: Week; pgName: string }) {
  const url = useLink(week.token);
  const toast = useToast();
  const message = groupMessage(pgName, url, closesOn(week.closesAt));
  return (
    <Card className="space-y-3">
      <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
        Residents’ link
      </p>
      <p className="text-base text-ink-muted">
        One link for everyone already living here. It shows only {pgName}’s rooms and closes on{' '}
        {closesOn(week.closesAt)}.
      </p>
      <div className="flex items-center gap-2 rounded-card bg-surface-2 p-3">
        <span
          className="min-w-0 flex-1 text-base font-semibold break-all"
          data-testid="residents-link"
        >
          {url}
        </span>
        <SecondaryButton
          onClick={() => {
            void navigator.clipboard?.writeText(url).then(
              () => toast('Link copied'),
              () => toast('Copy did not work. Press and hold the link instead.', 'bad'),
            );
          }}
        >
          Copy
        </SecondaryButton>
      </div>
      <div className="rounded-card bg-surface-2 p-3 text-base">
        <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
          Message for your WhatsApp group
        </p>
        <p className="mt-1.5 [overflow-wrap:anywhere]">“{message}”</p>
      </div>
      <div className="flex gap-2">
        <a
          href={whatsappShare(message)}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-12 flex-1 items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover"
        >
          Share on WhatsApp
        </a>
        <SecondaryButton className="min-h-12" onClick={() => window.print()}>
          Print poster
        </SecondaryButton>
      </div>
    </Card>
  );
}

/** Printed instead of the page (A4): the PG, what to do, the link. */
export function Poster({ week, pgName }: { week: Week; pgName: string }) {
  const url = useLink(week.token);
  return (
    <div className="hidden min-h-[90vh] flex-col items-center justify-center gap-6 p-10 text-center print:flex">
      <p className="text-2xl font-bold">dwelldesk</p>
      <h1 className="text-5xl font-bold">{pgName}</h1>
      <p className="text-2xl">Living here? Set up your stay on DwellDesk.</p>
      <p className="text-xl">Takes 2 minutes. Open this link on your phone:</p>
      <p className="rounded-xl border-4 border-ink p-6 font-display text-3xl font-bold break-all">
        {url}
      </p>
      <p className="text-xl">Open till {closesOn(week.closesAt)}.</p>
    </div>
  );
}

function AmountFields({
  rent,
  deposit,
  paidLabel,
  paid,
  errors,
}: {
  rent: number | null;
  deposit: number | null;
  paidLabel: string;
  paid: boolean;
  errors: Record<string, string> | undefined;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <TextField
          name="rent"
          label="Rent (₹)"
          inputMode="numeric"
          defaultValue={rent ?? ''}
          error={errors?.rent}
        />
        <TextField
          name="deposit"
          label="Deposit held (₹)"
          inputMode="numeric"
          defaultValue={deposit ?? ''}
          error={errors?.deposit}
        />
      </div>
      <label className="flex items-center gap-3 text-base font-semibold">
        <input type="checkbox" name="paid" defaultChecked={paid} className="h-5 w-5 accent-ink" />
        {paidLabel}
      </label>
    </>
  );
}

function WaitingCard({
  claim,
  bed,
  week,
  paidLabel,
  viewId,
}: {
  claim: WeekClaim;
  bed: WeekBed | undefined;
  week: Week;
  paidLabel: string;
  viewId: ((docId: string) => Promise<ActionResult<{ url: string }>>) | null;
}) {
  const [state, action, pending] = useActionState<State, FormData>(confirmClaim, null);
  const [busy, start] = useTransition();
  const toast = useToast();
  const e = state && !state.ok ? state.fieldErrors : undefined;
  const std = bed ? (week.standardRent[bed.size] ?? null) : null;
  // On success the card moves to Confirmed (the page refreshes).

  return (
    <ActionForm action={action} noValidate>
      <Card className="space-y-3">
        <input type="hidden" name="claimId" value={claim.id} />
        <div>
          <b className="block text-base">{claim.name}</b>
          <span className="block text-sm text-ink-muted">
            Room {bed ? `${bed.room}-${bed.label}` : '?'} · {safePhone(claim.phone)}
          </span>
        </div>
        <ul className="space-y-1 text-sm text-ink-muted">
          {claim.work && <li>{[claim.work, claim.homeTown].filter(Boolean).join(' · ')}</li>}
          {claim.family && <li>Family: {claim.family}</li>}
          <li>
            {viewId ? (
              claim.idDocId ? (
                <button
                  type="button"
                  className="min-h-tap font-semibold text-primary"
                  disabled={busy}
                  onClick={() =>
                    start(async () => {
                      const r = await viewId(claim.idDocId!);
                      if (r.ok) window.open(r.data.url, '_blank', 'noopener');
                      else toast(r.error.message, 'bad');
                    })
                  }
                >
                  See {idTypeLabel(claim.idType ?? '')} photo
                </button>
              ) : (
                'ID photo hasn’t arrived'
              )
            ) : (
              'ID photo sent · only the owner can open it'
            )}
          </li>
          <li>House rules agreed</li>
        </ul>
        <div className="space-y-3 rounded-card bg-surface-2 p-3">
          <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
            You fill · check your register
          </p>
          <AmountFields
            rent={claim.rent ?? std}
            deposit={claim.deposit ?? (std === null ? null : std * week.depositMonths)}
            paid={claim.paid ?? false}
            paidLabel={paidLabel}
            errors={e}
          />
        </div>
        <FormError message={state && !state.ok && !e ? state.error.message : null} />
        <div className="flex gap-2">
          <SecondaryButton
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await rejectClaim(claim.id);
                toast(r.ok ? 'Marked not living here' : r.error.message, r.ok ? 'good' : 'bad');
              })
            }
          >
            Not living here
          </SecondaryButton>
          <PrimaryButton type="submit" disabled={pending} className="flex-1">
            {pending ? 'Confirming…' : 'Confirm'}
          </PrimaryButton>
        </div>
      </Card>
    </ActionForm>
  );
}

function AddForm({
  bed,
  week,
  paidLabel,
  onDone,
}: {
  bed: WeekBed;
  week: Week;
  paidLabel: string;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState<State, FormData>(addResident, null);
  const e = state && !state.ok ? state.fieldErrors : undefined;
  const std = week.standardRent[bed.size] ?? null;
  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);
  return (
    <ActionForm action={action} className="space-y-3 rounded-card bg-surface-2 p-3" noValidate>
      <input type="hidden" name="bedId" value={bed.id} />
      <TextField name="name" label="Their name" error={e?.name} />
      <TextField
        name="phone"
        label="Mobile number"
        type="tel"
        inputMode="numeric"
        leading="+91"
        error={e?.phone}
      />
      <AmountFields
        rent={std}
        deposit={std === null ? null : std * week.depositMonths}
        paid={false}
        paidLabel={paidLabel}
        errors={e}
      />
      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Adding…' : `Add to Room ${bed.room}-${bed.label}`}
      </PrimaryButton>
    </ActionForm>
  );
}

export function ResidentsWeekScreen({
  week,
  pgName,
  monthName,
  isOwner,
  ownerName,
  viewId,
}: {
  week: Week;
  pgName: string;
  monthName: string;
  isOwner: boolean;
  ownerName: string;
  viewId: ((docId: string) => Promise<ActionResult<{ url: string }>>) | null;
}) {
  const [adding, setAdding] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const toast = useToast();
  const url = useLink(week.token);
  const bedOf = (id: string) => week.beds.find((b) => b.id === id);
  const claimed = new Set(week.claims.map((c) => c.bedId));
  const waiting = week.claims.filter((c) => c.status === 'waiting');
  const confirmed = week.claims.filter((c) => c.status === 'confirmed');
  const notFilled = week.beds.filter((b) => !claimed.has(b.id) && !week.emptyBedIds.includes(b.id));
  const empty = week.beds.filter((b) => week.emptyBedIds.includes(b.id));
  const s = weekStats(week);
  const paidLabel = `${monthName} rent already paid`;

  return (
    <>
      <div className="space-y-5 print:hidden">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
            {pgName} · link open till {closesOn(week.closesAt)}
          </p>
          <h1 className="text-2xl font-bold text-ink">Existing residents</h1>
        </div>
        <Card>
          <ProgressBar week={week} />
        </Card>

        <section className="space-y-3" aria-labelledby="h-wait">
          <h2 id="h-wait" className="text-lg font-bold">
            Waiting for you · {waiting.length}
          </h2>
          {waiting.length ? (
            <>
              <p className="text-base text-ink-muted">
                They filled in their own details. Add rent and deposit from your register, then
                confirm.
              </p>
              {waiting.map((c) => (
                <WaitingCard
                  key={c.id}
                  claim={c}
                  bed={bedOf(c.bedId)}
                  week={week}
                  paidLabel={paidLabel}
                  viewId={viewId}
                />
              ))}
            </>
          ) : (
            <Card className="text-base text-ink-muted">Nothing waiting. Nice.</Card>
          )}
        </section>

        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Not filled yet · {notFilled.length}</h2>
            {notFilled.length > 0 && (
              <a
                href={whatsappShare(reminderMessage(pgName, url, notFilled.length))}
                target="_blank"
                rel="noreferrer"
                className="min-h-tap content-center text-base font-semibold text-primary"
              >
                Remind the group
              </a>
            )}
          </div>
          <p className="text-base text-ink-muted">
            Someone living here who won’t fill the form? Add them yourself. Bed really empty? Mark
            it.
          </p>
          <ul>
            {notFilled.map((b) => (
              <li key={b.id} className="border-b border-line py-2 last:border-0">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <b className="block text-base">
                      Room {b.room}-{b.label}
                    </b>
                    <span className="block text-sm text-ink-muted">
                      {week.standardRent[b.size]
                        ? `${rupees(week.standardRent[b.size]!)} standard`
                        : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Room ${b.room}-${b.label} is empty`}
                    className="min-h-tap px-2 text-base font-semibold text-ink-muted"
                    onClick={() =>
                      start(async () => {
                        const r = await markEmpty(b.id, true);
                        if (!r.ok) toast(r.error.message, 'bad');
                      })
                    }
                  >
                    Empty
                  </button>
                  <SecondaryButton
                    aria-label={`Add someone to Room ${b.room}-${b.label}`}
                    aria-expanded={adding === b.id}
                    onClick={() => setAdding(adding === b.id ? null : b.id)}
                  >
                    Add
                  </SecondaryButton>
                </div>
                {adding === b.id && (
                  <div className="mt-2">
                    <AddForm
                      bed={b}
                      week={week}
                      paidLabel={paidLabel}
                      onDone={() => {
                        setAdding(null);
                        toast('Added');
                      }}
                    />
                  </div>
                )}
              </li>
            ))}
            {notFilled.length === 0 && (
              <li className="text-base text-ink-muted">Every bed is filled or marked empty.</li>
            )}
          </ul>
          {empty.length > 0 && (
            <p className="text-sm text-ink-muted">
              Empty:{' '}
              {empty.map((b, i) => (
                <span key={b.id}>
                  {i > 0 && ', '}
                  <button
                    type="button"
                    className="font-semibold text-primary"
                    aria-label={`Room ${b.room}-${b.label} is not empty`}
                    onClick={() => start(async () => void (await markEmpty(b.id, false)))}
                  >
                    {b.room}-{b.label}
                  </button>
                </span>
              ))}
            </p>
          )}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-lg font-bold">Confirmed · {confirmed.length}</h2>
          <ul>
            {confirmed.map((c) => {
              const b = bedOf(c.bedId);
              return (
                <li
                  key={c.id}
                  className="flex items-center gap-2 border-b border-line py-2 last:border-0"
                >
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-base">{c.name}</b>
                    <span className="block text-sm text-ink-muted">
                      Room {b ? `${b.room}-${b.label}` : '?'} · {rupees(c.rent ?? 0)} rent ·{' '}
                      {rupees(c.deposit ?? 0)} deposit
                    </span>
                  </span>
                  <StatusPill tone={c.paid ? 'good' : 'warn'}>
                    {monthName.slice(0, 3)} {c.paid ? 'paid' : 'due'}
                  </StatusPill>
                  <button
                    type="button"
                    className="min-h-tap px-2 text-base font-semibold text-ink-muted"
                    aria-label={`Edit ${c.name}`}
                    onClick={() => start(async () => void (await reopenClaim(c.id)))}
                  >
                    Edit
                  </button>
                </li>
              );
            })}
            {confirmed.length === 0 && (
              <li className="text-base text-ink-muted">No one confirmed yet.</li>
            )}
          </ul>
        </Card>

        {isOwner ? (
          <Card className="space-y-3">
            <h2 className="text-lg font-bold">Lock the resident list</h2>
            <p className="text-base text-ink-muted">
              {waiting.length
                ? `Check the ${waiting.length} waiting first.`
                : `${s.confirmed} residents start on DwellDesk. Bills start on the 1st of next month; unpaid ${monthName} rent is due now. ${s.notFilled + s.empty} beds without anyone will show as vacant.`}
            </p>
            <PrimaryButton
              disabled={waiting.length > 0 || busy}
              onClick={() =>
                start(async () => {
                  const r = await lockResidents();
                  toast(
                    r.ok ? `Locked: ${r.data} residents on DwellDesk` : r.error.message,
                    r.ok ? 'good' : 'bad',
                  );
                })
              }
            >
              Lock resident list
            </PrimaryButton>
          </Card>
        ) : (
          <p className="text-base text-ink-muted">
            {ownerName} locks the list once everyone is checked.
          </p>
        )}

        <ShareLink week={week} pgName={pgName} />
      </div>
      <Poster week={week} pgName={pgName} />
    </>
  );
}
