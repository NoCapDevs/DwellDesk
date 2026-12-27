'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { formatDate, formatINR, formatPhone, type LocalDate } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, Sheet, StatusPill, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import { JoiningLinkPanel, type InviteAction, type StopLinkAction } from '@/components/JoiningLink';
import type { LinkInfo } from '@/lib/bed-board';
import type { ActionResult } from '@/lib/action';
import type { TenantDetail } from '@/lib/bed-board';
import {
  allBeds,
  countBoard,
  filterBoard,
  statusLabel,
  type BoardBed,
  type BoardFilter,
  type BoardFloor,
} from '@/lib/bed-board-model';

type State = ActionResult | null;
type Action = (prev: State, form: FormData) => Promise<State>;

export interface OwnerActions {
  addTenant: Action;
  changeRent: Action;
  moveTenant: Action;
  setLeaving: Action;
}

const FILTERS: { value: BoardFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'empty', label: 'Empty' },
  { value: 'leaving', label: 'Leaving' },
  { value: 'new', label: 'New' },
  { value: 'maintenance', label: 'Maintenance' },
];

const safePhone = (p: string) => {
  try {
    return formatPhone(p);
  } catch {
    return p;
  }
};

/**
 * Bed board (spec docs/specs/2026-12-12-bed-board). Owners get `actions` and `details`
 * with rent; wardens get a read-only board with phones and rent due.
 */
export function BedBoard({
  floors,
  today,
  details,
  actions,
  owingTenancyIds,
  invite,
  stopLink,
  linkInfo,
  pgName = 'your PG',
}: {
  floors: BoardFloor[];
  today: LocalDate;
  details: Record<string, TenantDetail>;
  actions?: OwnerActions;
  /** Owner and warden: send a joining link for an empty bed (1.7). */
  invite?: InviteAction;
  stopLink?: StopLinkAction;
  linkInfo?: LinkInfo;
  pgName?: string;
  /** Tenancies with rent due, for the "Rent due" filter. */
  owingTenancyIds?: string[];
}) {
  const owing = useMemo(() => new Set(owingTenancyIds ?? []), [owingTenancyIds]);
  const filters = owingTenancyIds
    ? [...FILTERS, { value: 'due' as const, label: 'Rent due' }]
    : FILTERS;
  const [filter, setFilter] = useState<BoardFilter>('all');
  const [selected, setSelected] = useState<BoardBed | null>(null);
  const counts = useMemo(() => countBoard(floors), [floors]);
  const shown = useMemo(
    () => filterBoard(floors, filter, today, owing),
    [floors, filter, today, owing],
  );
  const roomOf = useMemo(() => {
    const m = new Map<string, { id: string; name: string; beds: number }>();
    for (const f of floors)
      for (const r of f.rooms)
        for (const b of r.beds) m.set(b.id, { id: r.id, name: r.name, beds: r.beds.length });
    return m;
  }, [floors]);
  const bedName = (b: BoardBed) => `Room ${roomOf.get(b.id)?.name ?? ''} · ${b.label}`;

  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        {[
          ['Empty', counts.empty],
          ['Leaving', counts.leaving],
          ['Occupied', counts.occupied],
        ].map(([label, n]) => (
          <Card key={label} className="p-3 text-center">
            <p className="num text-2xl font-bold text-ink">{n}</p>
            <p className="text-sm text-ink-muted">{label}</p>
          </Card>
        ))}
      </div>

      <div role="group" aria-label="Show beds" className="flex gap-2 overflow-x-auto pb-1">
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
            className="min-h-tap shrink-0 rounded-full border border-line bg-surface px-4 text-base font-semibold aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
          >
            {f.label}
          </button>
        ))}
      </div>

      {shown.length === 0 && (
        <Card>
          <p className="text-base">No beds here right now.</p>
        </Card>
      )}

      {shown.map((floor) => (
        <section key={floor.id} aria-labelledby={`floor-${floor.id}`} className="space-y-2">
          <h2 id={`floor-${floor.id}`} className="text-lg font-bold text-ink">
            {floor.name}
          </h2>
          {floor.rooms.map((room) => (
            <Card key={room.id} className="p-3">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="num text-base font-bold">Room {room.name}</p>
                {(linkInfo?.amenities[room.id]?.length ?? 0) > 0 && (
                  <p className="text-sm text-ink-muted">
                    {linkInfo!.amenities[room.id]!.join(' · ')}
                  </p>
                )}
              </div>
              <ul className="space-y-2">
                {room.beds.map((b) => {
                  const s = statusLabel(b);
                  const clickable = Boolean(actions) || Boolean(invite) || b.tenancyId !== null;
                  const body = (
                    <span className="flex min-h-12 items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block text-base font-semibold">Bed {b.label}</span>
                        <span className="block truncate text-sm text-ink-muted">
                          {b.tenantName ?? (b.nextTenantName ? `Next: ${b.nextTenantName}` : '')}
                        </span>
                      </span>
                      <StatusPill tone={s.tone}>{s.text}</StatusPill>
                    </span>
                  );
                  return (
                    <li key={b.id}>
                      {clickable && b.status !== 'blocked' ? (
                        <button
                          type="button"
                          onClick={() => setSelected(b)}
                          aria-label={`Room ${room.name} bed ${b.label}, ${s.text}${b.tenantName ? `, ${b.tenantName}` : ''}`}
                          className="w-full rounded-xl px-2 text-left hover:bg-ground"
                        >
                          {body}
                        </button>
                      ) : (
                        <div className="px-2">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </section>
      ))}

      <Sheet
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? bedName(selected) : ''}
      >
        {selected &&
          (selected.tenancyId ? (
            <TenantPanel
              key={selected.id}
              bed={selected}
              detail={details[selected.tenancyId]}
              actions={actions}
              today={today}
              freeBeds={allBeds(floors)
                .filter((b) => b.status === 'vacant')
                .map((b) => ({ id: b.id, name: bedName(b) }))}
              onDone={() => setSelected(null)}
            />
          ) : (
            <EmptyBedPanel
              key={selected.id}
              bed={selected}
              name={bedName(selected)}
              actions={actions}
              invite={
                invite && stopLink && linkInfo
                  ? { action: invite, stop: stopLink, info: linkInfo }
                  : undefined
              }
              room={roomOf.get(selected.id) ?? { id: '', name: '', beds: 1 }}
              pgName={pgName}
              today={today}
              onDone={() => setSelected(null)}
            />
          ))}
      </Sheet>
    </>
  );
}

function useDone(state: State, message: string, onDone: () => void) {
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) {
      toast(message);
      onDone();
    }
  }, [state, message, toast, onDone]);
}

function MoneyField(props: {
  name: string;
  label: string;
  hint?: string;
  error?: string | undefined;
  defaultValue?: string;
}) {
  return <TextField inputMode="numeric" leading="₹" placeholder="0" {...props} />;
}

function EmptyBedPanel({
  bed,
  name,
  actions,
  invite,
  room,
  pgName,
  today,
  onDone,
}: {
  bed: BoardBed;
  name: string;
  actions: OwnerActions | undefined;
  invite: { action: InviteAction; stop: StopLinkAction; info: LinkInfo } | undefined;
  room: { id: string; name: string; beds: number };
  pgName: string;
  today: LocalDate;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<'link' | 'add'>(invite ? 'link' : 'add');
  if (bed.status === 'reserved') {
    return (
      <div className="space-y-4">
        <p className="text-base">
          {bed.nextTenantName} joins on {bed.joiningOn ? formatDate(bed.joiningOn, true) : ''}.
        </p>
        {actions && bed.nextTenancyId && (
          <Link
            href={`/owner/approvals/${bed.nextTenancyId}`}
            className="flex min-h-12 items-center justify-center rounded-xl border border-line text-base font-semibold text-primary"
          >
            See their details →
          </Link>
        )}
        {actions && (
          <AddTenantForm bed={bed} action={actions.addTenant} today={today} onDone={onDone} />
        )}
      </div>
    );
  }
  if (mode === 'link' && invite) {
    return (
      <div className="space-y-3">
        <JoiningLinkPanel
          bedId={bed.id}
          bedName={name}
          roomId={room.id}
          bedsInRoom={room.beds}
          pgName={pgName}
          today={today}
          heldUntil={bed.heldUntil}
          info={invite.info}
          action={invite.action}
          stop={invite.stop}
        />
        {actions && (
          <button
            type="button"
            onClick={() => setMode('add')}
            className="min-h-tap w-full text-base font-semibold text-primary"
          >
            Or add the resident yourself
          </button>
        )}
      </div>
    );
  }
  return actions ? (
    <AddTenantForm bed={bed} action={actions.addTenant} today={today} onDone={onDone} />
  ) : null;
}

function AddTenantForm({
  bed,
  action,
  today,
  onDone,
}: {
  bed: BoardBed;
  action: Action;
  today: LocalDate;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, 'Resident added', onDone);
  const e = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="bedId" value={bed.id} />
      {bed.status === 'reserved' && bed.joiningOn && (
        <p className="text-base text-ink-muted">
          {bed.nextTenantName} joins on {formatDate(bed.joiningOn)}. A stay here must end before
          then.
        </p>
      )}
      <TextField name="name" label="Resident's name" autoComplete="off" error={e?.name} />
      <TextField
        name="phone"
        label="Mobile number"
        type="tel"
        inputMode="numeric"
        leading="+91"
        placeholder="98765 43210"
        error={e?.phone}
      />
      <TextField
        name="joinDate"
        label="Joining date"
        type="date"
        defaultValue={today}
        error={e?.joinDate}
      />
      <MoneyField name="rent" label="Monthly rent" error={e?.rent} />
      <MoneyField
        name="food"
        label="Food per month"
        hint="Leave empty if not taken"
        error={e?.food}
      />
      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Adding…' : 'Add resident'}
      </PrimaryButton>
    </ActionForm>
  );
}

type Mode = 'view' | 'rent' | 'move' | 'leave';

function TenantPanel({
  bed,
  detail,
  actions,
  today,
  freeBeds,
  onDone,
}: {
  bed: BoardBed;
  detail: TenantDetail | undefined;
  actions: OwnerActions | undefined;
  today: LocalDate;
  freeBeds: { id: string; name: string }[];
  onDone: () => void;
}) {
  const [mode, setMode] = useState<Mode>('view');
  const rent = detail?.rent ?? null;
  const food = rent?.addOns.find((a) => a.code === 'food');

  if (mode === 'rent' && actions) {
    return (
      <ChangeRentForm
        tenancyId={bed.tenancyId!}
        action={actions.changeRent}
        today={today}
        onDone={onDone}
      />
    );
  }
  if (mode === 'move' && actions) {
    return (
      <MoveForm
        tenancyId={bed.tenancyId!}
        action={actions.moveTenant}
        today={today}
        beds={freeBeds}
        onDone={onDone}
      />
    );
  }
  if (mode === 'leave' && actions) {
    return <LeavingForm bed={bed} action={actions.setLeaving} today={today} onDone={onDone} />;
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-xl font-bold">{bed.tenantName}</p>
        {detail?.phone && (
          <a href={`tel:${detail.phone}`} className="block text-base font-semibold text-primary">
            {safePhone(detail.phone)}
          </a>
        )}
        {bed.joinDate && (
          <p className="text-base text-ink-muted">
            Joined {formatDate(bed.joinDate, true)}
            {bed.inBedSince && bed.inBedSince !== bed.joinDate
              ? ` · in this bed since ${formatDate(bed.inBedSince)}`
              : ''}
          </p>
        )}
        {bed.leavingOn && (
          <p className="text-base font-semibold text-notice">
            Leaving {formatDate(bed.leavingOn, true)}
          </p>
        )}
      </div>

      {detail?.owes !== undefined && (
        <p className="text-base">
          Rent due <span className="num font-bold">{formatINR(detail.owes)}</span>
        </p>
      )}

      {rent && (
        <Card className="space-y-1 p-3">
          <p className="text-base">
            Rent <span className="num font-bold">{formatINR(rent.monthlyRent)}</span> a month
          </p>
          {food && (
            <p className="text-base">
              Food <span className="num font-bold">{formatINR(food.monthlyAmount)}</span> a month
            </p>
          )}
          {rent.next && (
            <p className="text-sm text-ink-muted">
              From {formatDate(rent.next.from)}: {formatINR(rent.next.monthlyRent)}
            </p>
          )}
        </Card>
      )}

      {actions && (
        <div className="space-y-2">
          {bed.leavingOn && !bed.nextTenancyId && (
            <Link
              href={`/owner/fill/${bed.id}`}
              className="flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover"
            >
              Fill this bed
            </Link>
          )}
          <SecondaryButton className="w-full" onClick={() => setMode('rent')}>
            Change rent
          </SecondaryButton>
          <SecondaryButton className="w-full" onClick={() => setMode('move')}>
            Move to another bed
          </SecondaryButton>
          <SecondaryButton className="w-full" onClick={() => setMode('leave')}>
            {bed.leavingOn ? 'Change leaving date' : 'Set leaving date'}
          </SecondaryButton>
          <Link
            href={`/owner/residents/${bed.tenancyId}`}
            className="flex min-h-12 items-center justify-center text-base font-semibold text-primary"
          >
            Payments and details →
          </Link>
          <Link
            href={`/owner/beds/move-out/${bed.tenancyId}`}
            className="flex min-h-12 items-center justify-center text-base font-semibold text-primary"
          >
            Move-out and deposit →
          </Link>
        </div>
      )}
    </div>
  );
}

function ChangeRentForm({
  tenancyId,
  action,
  today,
  onDone,
}: {
  tenancyId: string;
  action: Action;
  today: LocalDate;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, 'Rent updated', onDone);
  const e = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="tenancyId" value={tenancyId} />
      <MoneyField name="rent" label="New monthly rent" error={e?.rent} />
      <MoneyField
        name="food"
        label="Food per month"
        hint="Leave empty if not taken"
        error={e?.food}
      />
      <TextField name="from" label="From" type="date" defaultValue={today} error={e?.from} />
      <p className="text-sm text-ink-muted">The old rent stays on record for earlier months.</p>
      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Save new rent'}
      </PrimaryButton>
    </ActionForm>
  );
}

function MoveForm({
  tenancyId,
  action,
  today,
  beds,
  onDone,
}: {
  tenancyId: string;
  action: Action;
  today: LocalDate;
  beds: { id: string; name: string }[];
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, 'Resident moved', onDone);
  const e = state && !state.ok ? state.fieldErrors : undefined;
  if (beds.length === 0) return <p className="text-base">There are no empty beds to move to.</p>;
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="tenancyId" value={tenancyId} />
      <label className="block">
        <span className="mb-1 block text-base font-semibold">Move to</span>
        <select
          name="bedId"
          defaultValue=""
          className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
        >
          <option value="" disabled>
            Pick an empty bed
          </option>
          {beds.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        {e?.bedId && <span className="mt-1 block text-base text-danger">{e.bedId}</span>}
      </label>
      <TextField name="from" label="Moving on" type="date" defaultValue={today} error={e?.from} />
      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Moving…' : 'Move resident'}
      </PrimaryButton>
    </ActionForm>
  );
}

function LeavingForm({
  bed,
  action,
  today,
  onDone,
}: {
  bed: BoardBed;
  action: Action;
  today: LocalDate;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, 'Leaving date saved', onDone);
  const e = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <div className="space-y-4">
      <ActionForm action={formAction} className="space-y-4" noValidate>
        <input type="hidden" name="tenancyId" value={bed.tenancyId!} />
        <TextField
          name="date"
          label="Last day in the bed"
          type="date"
          defaultValue={bed.leavingOn ?? today}
          error={e?.date}
        />
        <FormError message={state && !state.ok && !e ? state.error.message : null} />
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save leaving date'}
        </PrimaryButton>
      </ActionForm>
      {bed.leavingOn && (
        <ActionForm action={formAction}>
          <input type="hidden" name="tenancyId" value={bed.tenancyId!} />
          <input type="hidden" name="date" value="" />
          <button
            type="submit"
            disabled={pending}
            className="min-h-tap text-base font-semibold text-danger"
          >
            They&apos;re not leaving
          </button>
        </ActionForm>
      )}
    </div>
  );
}
