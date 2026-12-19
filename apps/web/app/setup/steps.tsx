'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import {
  floorTitle,
  layoutTotals,
  MAX_FLOORS,
  MAX_ROOMS_PER_FLOOR,
  MAX_SETUP_BEDS_PER_ROOM,
  roomNumber,
  roomSizes,
  sharingLabel,
  type FloorPlan,
} from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import {
  addSetupWarden,
  goLive,
  removeSetupWarden,
  saveDetails,
  saveRooms,
  saveRules,
  saveWardens,
} from './actions';
import { Chips } from './Chips';
import {
  DEPOSITS,
  DUE_DAYS,
  LATE_FEES,
  LOCK_INS,
  NOTICES,
  PG_TYPES,
  daysLabel,
  lateFeeKey,
  lateFeeLabel,
  monthsLabel,
  ordinal,
  type LateFee,
} from './options';

type State = ActionResult | null;

const backClass =
  'flex min-h-12 items-center justify-center rounded-md border border-line-strong bg-surface px-5 text-base font-semibold text-ink';

function Nav({
  step,
  pending,
  label = 'Continue',
  pendingLabel = 'Saving…',
}: {
  step: number;
  pending: boolean;
  label?: string;
  pendingLabel?: string;
}) {
  return (
    <div className="flex gap-2 pt-2">
      {step > 1 && (
        <Link href={`/setup?step=${step - 1}`} className={backClass}>
          Back
        </Link>
      )}
      <PrimaryButton type="submit" disabled={pending} className="flex-1">
        {pending ? pendingLabel : label}
      </PrimaryButton>
    </div>
  );
}

const errorsOf = (s: State) => (s && !s.ok ? s.fieldErrors : undefined);
const messageOf = (s: State) => (s && !s.ok && !s.fieldErrors ? s.error.message : null);

// ① --------------------------------------------------------------------------
export function DetailsStep({
  initial,
}: {
  initial: {
    propertyId: string | null;
    name: string;
    place: string;
    pgType: string | null;
    upiId: string;
  };
}) {
  const [state, action, pending] = useActionState<State, FormData>(saveDetails, null);
  const e = errorsOf(state);
  return (
    <ActionForm action={action} className="space-y-4" noValidate>
      {initial.propertyId && <input type="hidden" name="propertyId" value={initial.propertyId} />}
      <TextField name="name" label="PG name" defaultValue={initial.name} error={e?.name} required />
      <TextField
        name="place"
        label="Area and city"
        placeholder="e.g. Wakad, Pune"
        defaultValue={initial.place}
        error={e?.place}
        required
      />
      <Chips
        name="pgType"
        legend="Type"
        options={PG_TYPES}
        defaultValue={initial.pgType}
        error={e?.pgType}
      />
      <TextField
        name="upiId"
        label="UPI ID for rent"
        hint="Rent goes straight to you. DwellDesk never holds money."
        placeholder="name@okaxis"
        autoCapitalize="none"
        autoComplete="off"
        defaultValue={initial.upiId}
        error={e?.upiId}
        required
      />
      <FormError message={messageOf(state)} />
      <Nav step={1} pending={pending} />
    </ActionForm>
  );
}

// ② --------------------------------------------------------------------------
export interface RulesValues {
  dueDay: number;
  depositMonths: number;
  noticeDays: number;
  lockInMonths: number;
  lateFee: LateFee;
}

/** The chip options, plus the saved value as its own chip when it matches none of them. */
function withCurrent<T extends number>(
  values: readonly T[],
  current: number,
  label: (n: number) => string,
) {
  const all: number[] = values.includes(current as T) ? [...values] : [...values, current];
  return all.map((n) => ({ value: String(n), label: label(n) }));
}

export function RulesStep({ propertyId, initial }: { propertyId: string; initial: RulesValues }) {
  const [state, action, pending] = useActionState<State, FormData>(saveRules, null);
  const e = errorsOf(state);
  const fees = LATE_FEES.some((f) => lateFeeKey(f) === lateFeeKey(initial.lateFee))
    ? LATE_FEES
    : [...LATE_FEES, initial.lateFee];
  return (
    <ActionForm action={action} className="space-y-5" noValidate>
      <input type="hidden" name="propertyId" value={propertyId} />
      <p className="text-base text-ink-muted">
        Every bill and reminder is worked out from these. You can change them later.
      </p>
      <Chips
        name="dueDay"
        legend="Rent due by"
        options={withCurrent(DUE_DAYS, initial.dueDay, ordinal)}
        defaultValue={String(initial.dueDay)}
        error={e?.dueDay}
      />
      <Chips
        name="depositMonths"
        legend="Deposit"
        options={DEPOSITS.map((d) => ({ value: String(d.value), label: d.label }))}
        defaultValue={String(initial.depositMonths)}
        error={e?.depositMonths}
      />
      <Chips
        name="noticeDays"
        legend="Notice to move out"
        options={withCurrent(NOTICES, initial.noticeDays, daysLabel)}
        defaultValue={String(initial.noticeDays)}
        error={e?.noticeDays}
      />
      <Chips
        name="lockInMonths"
        legend="Lock-in"
        options={withCurrent(LOCK_INS, initial.lockInMonths, monthsLabel)}
        defaultValue={String(initial.lockInMonths)}
        error={e?.lockInMonths}
      />
      <Chips
        name="lateFee"
        legend="Late fee"
        options={fees.map((f) => ({ value: lateFeeKey(f), label: lateFeeLabel(f) }))}
        defaultValue={lateFeeKey(initial.lateFee)}
        error={e?.lateFee}
      />
      <FormError message={messageOf(state)} />
      <Nav step={2} pending={pending} />
    </ActionForm>
  );
}

// ③ --------------------------------------------------------------------------
const SUGGESTED_RENT: Record<number, number> = {
  1: 13000,
  2: 10000,
  3: 8000,
  4: 7000,
  5: 6500,
  6: 6000,
};

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const btn =
    'flex h-11 w-11 items-center justify-center rounded-full border border-line-strong bg-surface text-xl font-semibold disabled:opacity-40';
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        className={btn}
        aria-label={`Fewer ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <b className="min-w-7 text-center font-display text-lg" aria-label={`${value} ${label}`}>
        {value}
      </b>
      <button
        type="button"
        className={btn}
        aria-label={`More ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </span>
  );
}

export function RoomsStep({
  propertyId,
  initialFloors,
  initialRents,
}: {
  propertyId: string;
  initialFloors: FloorPlan[];
  /** rupees per bed, by room size */
  initialRents: Record<number, number>;
}) {
  const [state, action, pending] = useActionState<State, FormData>(saveRooms, null);
  const [floors, setFloors] = useState<FloorPlan[]>(initialFloors);
  const [rents, setRents] = useState<Record<number, string>>(() =>
    Object.fromEntries(Object.entries(initialRents).map(([k, v]) => [k, String(v)])),
  );
  const e = errorsOf(state);
  const totals = layoutTotals(floors);
  const set = (i: number, patch: Partial<FloorPlan>) => {
    setFloors((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
    if (patch.beds && rents[patch.beds] === undefined)
      setRents((r) => ({ ...r, [patch.beds!]: String(SUGGESTED_RENT[patch.beds!] ?? '') }));
  };

  return (
    <ActionForm action={action} className="space-y-4" noValidate>
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="plan" value={JSON.stringify(floors)} />
      <p className="text-base text-ink-muted">
        Count rooms per floor and how many beds each room has. Fine details (AC, bathroom, balcony)
        get added room by room later, when you send a joining link.
      </p>
      {floors.map((f, i) => (
        <Card key={i} className="space-y-3 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <span>
              <b className="block text-base">{floorTitle(i)}</b>
              <span className="block text-sm text-ink-muted">
                Rooms {roomNumber(i, 1)}
                {f.rooms > 1 ? `–${roomNumber(i, f.rooms)}` : ''}
              </span>
            </span>
            <Stepper
              label={`rooms on ${floorTitle(i).toLowerCase()}`}
              value={f.rooms}
              min={1}
              max={MAX_ROOMS_PER_FLOOR}
              onChange={(rooms) => set(i, { rooms })}
            />
          </div>
          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="sr-only">Beds per room on {floorTitle(i).toLowerCase()}</legend>
            <span aria-hidden className="text-sm text-ink-muted">
              Beds per room
            </span>
            {Array.from({ length: MAX_SETUP_BEDS_PER_ROOM }, (_, n) => n + 1).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={f.beds === n}
                aria-label={`${n} ${n === 1 ? 'bed' : 'beds'} per room`}
                onClick={() => set(i, { beds: n })}
                className="min-h-9 min-w-9 rounded-full border border-line-strong bg-surface px-3 text-base font-semibold aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
              >
                {n}
              </button>
            ))}
          </fieldset>
        </Card>
      ))}
      <div className="flex flex-wrap gap-2">
        {floors.length < MAX_FLOORS && (
          <SecondaryButton onClick={() => setFloors((fs) => [...fs, { rooms: 4, beds: 2 }])}>
            + Add a floor
          </SecondaryButton>
        )}
        {floors.length > 1 && (
          <button
            type="button"
            className="min-h-tap px-3 text-base font-semibold text-ink-muted"
            onClick={() => setFloors((fs) => fs.slice(0, -1))}
          >
            Remove top floor
          </button>
        )}
      </div>
      <Card className="space-y-3">
        <div>
          <h2 className="text-lg font-bold">Standard rent per bed</h2>
          <p className="text-sm text-ink-muted">
            Used for joining links. A warden who changes it needs your OK.
          </p>
        </div>
        {roomSizes(floors).map((n) => (
          <div key={n}>
            <label className="flex items-center justify-between gap-3">
              <span className="text-base">
                <b>{sharingLabel(n)}</b> room
              </span>
              <span className="flex items-center gap-1.5">
                <span className="text-ink-muted">₹</span>
                <input
                  name={`rent-${n}`}
                  inputMode="numeric"
                  aria-label={`Rent per bed, ${sharingLabel(n)} room`}
                  aria-invalid={e?.[`rent-${n}`] ? true : undefined}
                  value={rents[n] ?? ''}
                  onChange={(ev) => setRents((r) => ({ ...r, [n]: ev.target.value }))}
                  className={`min-h-12 w-32 rounded-md border bg-surface px-3 text-right font-display text-lg ${e?.[`rent-${n}`] ? 'border-danger' : 'border-line-strong'}`}
                />
              </span>
            </label>
            {e?.[`rent-${n}`] && (
              <p role="alert" className="mt-1 text-right text-sm text-danger">
                {e[`rent-${n}`]}
              </p>
            )}
          </div>
        ))}
      </Card>
      <p className="rounded-card bg-surface-2 p-3 text-base" aria-live="polite">
        <b>{totals.beds} beds</b> in {totals.rooms} rooms
      </p>
      <FormError message={state && !state.ok ? state.error.message : null} />
      <Nav step={3} pending={pending} />
    </ActionForm>
  );
}

// ④ --------------------------------------------------------------------------
export interface PendingWarden {
  inviteId: string | null;
  name: string;
  email: string;
}

export function WardensStep({
  propertyId,
  selfManaged,
  wardens,
}: {
  propertyId: string;
  selfManaged: boolean;
  wardens: PendingWarden[];
}) {
  const [self, setSelf] = useState(selfManaged);
  const [state, action, pending] = useActionState<State, FormData>(addSetupWarden, null);
  const e = errorsOf(state);
  return (
    <div className="space-y-4">
      <form id="wardens-next" action={saveWardens}>
        <input type="hidden" name="propertyId" value={propertyId} />
        <label
          className={`flex cursor-pointer items-start gap-3 rounded-card bg-surface p-4 ${self ? 'border-2 border-ink' : 'border border-line'}`}
        >
          <input
            type="checkbox"
            name="selfManaged"
            checked={self}
            onChange={(ev) => setSelf(ev.target.checked)}
            className="mt-1 h-5 w-5 accent-ink"
          />
          <span>
            <b className="block text-base">I manage the PG myself</b>
            <span className="block text-base text-ink-muted">
              You’ll do the warden’s jobs too. Add a warden any time later.
            </span>
          </span>
        </label>
      </form>
      {!self && (
        <>
          <p className="text-base text-ink-muted">
            Add each warden’s email. They sign in with it on their own phone. No codes to share.
          </p>
          {wardens.length > 0 && (
            <Card className="p-0">
              <ul>
                {wardens.map((w) => (
                  <li
                    key={w.email}
                    className="flex items-center gap-3 border-b border-line p-3 last:border-0"
                  >
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-base">{w.name}</b>
                      <span className="block truncate text-sm text-ink-muted">{w.email}</span>
                    </span>
                    {w.inviteId && (
                      <form action={removeSetupWarden}>
                        <input type="hidden" name="propertyId" value={propertyId} />
                        <input type="hidden" name="inviteId" value={w.inviteId} />
                        <button
                          type="submit"
                          className="min-h-tap px-2 text-base font-semibold text-ink-muted"
                        >
                          Remove
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <ActionForm action={action} className="space-y-3" noValidate key={wardens.length}>
            <input type="hidden" name="propertyId" value={propertyId} />
            <TextField
              name="fullName"
              label="Warden's name"
              autoComplete="off"
              error={e?.fullName}
            />
            <TextField
              name="email"
              label="Warden's email"
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoComplete="off"
              error={e?.email}
            />
            <FormError message={messageOf(state)} />
            <SecondaryButton type="submit" disabled={pending} className="w-full">
              {pending ? 'Adding…' : '+ Add warden'}
            </SecondaryButton>
          </ActionForm>
        </>
      )}
      <div className="flex gap-2 pt-2">
        <Link href="/setup?step=3" className={backClass}>
          Back
        </Link>
        <PrimaryButton type="submit" form="wardens-next" className="flex-1">
          {!self && wardens.length === 0 ? 'Skip for now' : 'Continue'}
        </PrimaryButton>
      </div>
    </div>
  );
}

// ⑤ --------------------------------------------------------------------------
export function GoLiveButton({ propertyId }: { propertyId: string }) {
  const [state, action, pending] = useActionState<State, FormData>(goLive, null);
  return (
    <ActionForm action={action} className="space-y-3">
      <input type="hidden" name="propertyId" value={propertyId} />
      <FormError message={state && !state.ok ? state.error.message : null} />
      <Nav step={5} pending={pending} label="Go live" pendingLabel="Going live…" />
    </ActionForm>
  );
}
