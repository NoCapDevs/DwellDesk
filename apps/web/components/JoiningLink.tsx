'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { formatDate, sharingLabel, whatsappLink, type LocalDate } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import type { LinkInfo } from '@/lib/bed-board';
import { AMENITIES } from '@/lib/joining';
import type { LinkMade } from '@/lib/joining-actions';

type State = ActionResult<LinkMade> | null;
export type InviteAction = (prev: State, form: FormData) => Promise<State>;
export type StopLinkAction = (bedId: string) => Promise<ActionResult>;

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const heldTill = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

function LinkReady({
  made,
  bedName,
  pgName,
  standard,
}: {
  made: LinkMade;
  bedName: string;
  pgName: string;
  standard: number | null;
}) {
  const toast = useToast();
  const [link, setLink] = useState(`/j/${made.token}`);
  useEffect(() => setLink(`${window.location.origin}/j/${made.token}`), [made.token]);
  const first = made.name?.split(' ')[0];
  const text = `Hi${first ? ` ${first}` : ''}! Your bed at ${pgName} is ready: ${bedName}, ${rupees(made.rent / 100)}/month. Fill your details here (3 min): ${link}`;
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
        {bedName} held for 48 hours
      </p>
      <p className="text-lg font-bold">Link ready</p>
      <Card className="space-y-1 bg-surface-2">
        <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
          WhatsApp message{made.name ? ` to ${made.name}` : ''}
        </p>
        <p className="text-base [overflow-wrap:anywhere]" data-testid="join-message">
          “{text}”
        </p>
      </Card>
      {made.needsOk && (
        <p className="rounded-card bg-notice-tint p-3 text-base">
          Rent differs from your standard{standard ? ` ${rupees(standard)}` : ''}. Bills use the
          standard until the owner approves. The tenant can still move in.
        </p>
      )}
      <div className="flex gap-2">
        <SecondaryButton
          className="min-h-12 flex-1"
          onClick={() =>
            void navigator.clipboard?.writeText(link).then(
              () => toast('Link copied'),
              () => toast('Copy did not work. Press and hold the message instead.', 'bad'),
            )
          }
        >
          Copy link
        </SecondaryButton>
        <a
          href={whatsappLink(made.phone ?? '', text)}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-12 flex-1 items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover"
        >
          Share on WhatsApp
        </a>
      </div>
      <p className="break-all text-sm text-ink-muted" data-testid="join-link">
        {link}
      </p>
    </div>
  );
}

/** Create joining link (roadmap 1.7): the terms the tenant will see first. */
export function JoiningLinkPanel({
  bedId,
  bedName,
  roomId,
  bedsInRoom,
  pgName,
  today,
  earliest,
  heldUntil,
  info,
  action,
  stop,
}: {
  bedId: string;
  bedName: string;
  roomId: string;
  bedsInRoom: number;
  pgName: string;
  today: LocalDate;
  /** First day the bed is free (after someone leaves), if later than today. */
  earliest?: LocalDate | null;
  heldUntil?: string | null | undefined;
  info: LinkInfo;
  action: InviteAction;
  stop: StopLinkAction;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const [busy, start] = useTransition();
  const toast = useToast();
  const e = state && !state.ok ? state.fieldErrors : undefined;
  const standard = info.standardRent[bedsInRoom] ?? null;
  const saved = info.amenities[roomId] ?? [];

  if (state?.ok) {
    return <LinkReady made={state.data} bedName={bedName} pgName={pgName} standard={standard} />;
  }

  const from = earliest && earliest > today ? earliest : today;
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="bedId" value={bedId} />
      {info.enquiry && <input type="hidden" name="enquiryId" value={info.enquiry.id} />}
      <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
        Joining link · {sharingLabel(bedsInRoom)}
      </p>
      {heldUntil && (
        <Card className="space-y-2 bg-notice-tint">
          <p className="text-base">
            A link was sent for this bed. It’s held till {heldTill(heldUntil)}. A new link stops the
            old one.
          </p>
          <SecondaryButton
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await stop(bedId);
                toast(
                  r.ok ? 'Link stopped. The bed is free.' : r.error.message,
                  r.ok ? 'good' : 'bad',
                );
              })
            }
          >
            Stop the link
          </SecondaryButton>
        </Card>
      )}
      {earliest && earliest > today && (
        <p className="text-base">This bed is free from {formatDate(earliest, true)}.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <TextField
          name="rent"
          label="Rent / month (₹)"
          inputMode="numeric"
          defaultValue={standard ?? ''}
          error={e?.rent}
        />
        <TextField
          name="deposit"
          label="Deposit (₹)"
          inputMode="numeric"
          defaultValue={standard === null ? '' : standard * info.depositMonths}
          error={e?.deposit}
        />
      </div>
      {!info.isOwner && (
        <p className="text-sm text-ink-muted">
          {standard
            ? `Standard rent for this room is ${rupees(standard)}. The owner approves everyone who joins.`
            : 'No standard rent is set for this room size. The owner approves everyone who joins.'}
        </p>
      )}
      <TextField
        name="joinDate"
        label="Moving in"
        type="date"
        defaultValue={from}
        error={e?.joinDate}
      />
      <fieldset>
        <legend className="mb-2 text-base font-semibold">
          In this room{' '}
          <small className="font-normal text-ink-muted">
            {saved.length
              ? 'Saved from last time. Change if needed.'
              : 'Pick once. Saved for this room.'}
          </small>
        </legend>
        <div className="flex flex-wrap gap-2">
          {AMENITIES.map((a) => (
            <label
              key={a}
              className="flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong bg-surface px-4 text-base font-semibold has-checked:border-ink has-checked:bg-ink has-checked:text-white"
            >
              <input
                type="checkbox"
                name="amenity"
                value={a}
                defaultChecked={saved.includes(a)}
                className="sr-only"
              />
              {a}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <TextField
          name="name"
          label="Tenant’s name"
          hint="Optional"
          defaultValue={info.enquiry?.name}
          error={e?.name}
        />
        <TextField
          name="phone"
          label="Their mobile"
          hint="Optional"
          type="tel"
          inputMode="numeric"
          defaultValue={info.enquiry?.phone.replace(/^\+91/, '')}
          error={e?.phone}
        />
      </div>
      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Making link…' : heldUntil ? 'Make a new link' : 'Create joining link'}
      </PrimaryButton>
      <p className="text-sm text-ink-muted">
        The tenant sees these exact terms before filling anything in. The bed is held while the link
        is open.
      </p>
    </ActionForm>
  );
}
