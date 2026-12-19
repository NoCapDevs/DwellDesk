'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { formatPhone } from '@dwelldesk/core';
import {
  ActionBar,
  Card,
  PrimaryButton,
  SecondaryButton,
  Sheet,
  StatusPill,
  useToast,
} from '@dwelldesk/ui';
import { ChoiceGroup, FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { ActionForm } from '@/components/ActionForm';
import { PHONE_SIGN_IN_ENABLED } from '@/lib/auth-config';
import { cancelInvite, inviteWarden, removeWarden, updateWardenBuildings } from './actions';

export interface Building {
  id: string;
  name: string;
}
export interface Warden {
  membershipId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  propertyIds: string[];
}
export interface PendingInvite {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  propertyIds: string[];
}

type State = ActionResult | null;

function buildingNames(ids: readonly string[], all: readonly Building[]): string {
  return (
    all
      .filter((b) => ids.includes(b.id))
      .map((b) => b.name)
      .join(', ') || 'No PG'
  );
}

const safePhone = (p: string | null) => {
  if (!p) return '';
  try {
    return formatPhone(p);
  } catch {
    return p;
  }
};

/** Phone if they have one, else email. */
const contactOf = (c: { phone: string | null; email: string | null }) =>
  c.phone ? safePhone(c.phone) : (c.email ?? '');

export function StaffScreen({
  wardens,
  invites,
  buildings,
}: {
  wardens: Warden[];
  invites: PendingInvite[];
  buildings: Building[];
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Warden | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const choices = buildings.map((b) => ({ value: b.id, label: b.name }));

  return (
    <>
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-ink">Staff</h1>
        {wardens.length === 0 && invites.length === 0 && (
          <Card>
            <p className="text-base">
              Add your warden&apos;s {PHONE_SIGN_IN_ENABLED ? 'mobile number or email' : 'email'}.
              They sign in with it and see only the PGs you pick.
            </p>
          </Card>
        )}
        <ul className="space-y-2">
          {wardens.map((w) => (
            <li key={w.membershipId}>
              <button type="button" onClick={() => setEditing(w)} className="w-full text-left">
                <Card className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold">{w.name ?? contactOf(w)}</p>
                    {w.name && <p className="truncate text-sm text-ink-muted">{contactOf(w)}</p>}
                    <p className="text-sm text-ink-muted">
                      {buildingNames(w.propertyIds, buildings)}
                    </p>
                  </div>
                  <StatusPill tone="good">Warden</StatusPill>
                </Card>
              </button>
            </li>
          ))}
          {invites.map((i) => (
            <li key={i.id}>
              <Card className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold">{i.name ?? contactOf(i)}</p>
                    {i.name && <p className="truncate text-sm text-ink-muted">{contactOf(i)}</p>}
                    <p className="text-sm text-ink-muted">
                      {buildingNames(i.propertyIds, buildings)}
                    </p>
                  </div>
                  <StatusPill tone="warn">Not signed in yet</StatusPill>
                </div>
                <button
                  type="button"
                  disabled={pending}
                  className="min-h-tap text-base font-semibold text-danger"
                  onClick={() =>
                    startTransition(async () => {
                      const r = await cancelInvite(i.id);
                      toast(r.ok ? 'Invite cancelled' : r.error.message, r.ok ? 'good' : 'bad');
                    })
                  }
                >
                  Cancel invite
                </button>
              </Card>
            </li>
          ))}
        </ul>
      </div>

      <ActionBar>
        <PrimaryButton onClick={() => setAdding(true)} disabled={buildings.length === 0}>
          Add warden
        </PrimaryButton>
      </ActionBar>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add warden">
        {adding && <InviteForm choices={choices} onDone={() => setAdding(false)} />}
      </Sheet>

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title="Warden">
        {editing && (
          <EditForm
            key={editing.membershipId}
            warden={editing}
            choices={choices}
            onDone={() => setEditing(null)}
          />
        )}
      </Sheet>
    </>
  );
}

function InviteForm({
  choices,
  onDone,
}: {
  choices: { value: string; label: string }[];
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState<State, FormData>(inviteWarden, null);
  const [contact, setContact] = useState<'phone' | 'email'>(
    PHONE_SIGN_IN_ENABLED ? 'phone' : 'email',
  );
  const toast = useToast();
  const e = state && !state.ok ? state.fieldErrors : undefined;

  useEffect(() => {
    if (state?.ok) {
      toast('Warden added. Ask them to sign in with that email.');
      onDone();
    }
  }, [state, toast, onDone]);

  return (
    <ActionForm action={action} className="space-y-4" noValidate>
      <TextField name="fullName" label="Warden's name" autoComplete="off" error={e?.fullName} />
      {PHONE_SIGN_IN_ENABLED ? (
        <fieldset>
          <legend className="mb-2 text-base font-semibold">How will they sign in?</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['phone', 'Mobile number'],
                ['email', 'Email'],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-line bg-surface p-2 text-base font-semibold has-[:checked]:border-ink has-[:checked]:bg-primary-tint"
              >
                <input
                  type="radio"
                  name="contact"
                  value={value}
                  checked={contact === value}
                  onChange={() => setContact(value)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <input type="hidden" name="contact" value="email" />
      )}
      {contact === 'phone' ? (
        <TextField
          key="phone"
          name="phone"
          label="Warden's mobile number"
          type="tel"
          inputMode="numeric"
          leading="+91"
          placeholder="98765 43210"
          error={e?.phone}
        />
      ) : (
        <TextField
          key="email"
          name="email"
          label="Warden's email"
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoComplete="off"
          placeholder="name@example.com"
          error={e?.email}
        />
      )}
      <ChoiceGroup
        name="propertyIds"
        legend="PGs they look after"
        multiple
        choices={choices}
        defaultValues={choices.length === 1 ? [choices[0]!.value] : []}
        error={e?.propertyIds}
      />
      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Adding…' : 'Add warden'}
      </PrimaryButton>
    </ActionForm>
  );
}

function EditForm({
  warden,
  choices,
  onDone,
}: {
  warden: Warden;
  choices: { value: string; label: string }[];
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState<State, FormData>(updateWardenBuildings, null);
  const [removing, startRemove] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const toast = useToast();
  const e = state && !state.ok ? state.fieldErrors : undefined;

  useEffect(() => {
    if (state?.ok) {
      toast('PGs updated');
      onDone();
    }
  }, [state, toast, onDone]);

  return (
    <div className="space-y-4">
      <p className="text-base">
        <span className="font-bold">{warden.name ?? contactOf(warden)}</span>
        {warden.name && <span className="text-ink-muted"> · {contactOf(warden)}</span>}
      </p>
      <ActionForm action={action} className="space-y-4" noValidate>
        <input type="hidden" name="membershipId" value={warden.membershipId} />
        <ChoiceGroup
          name="propertyIds"
          legend="PGs they look after"
          multiple
          choices={choices}
          defaultValues={warden.propertyIds}
          error={e?.propertyIds}
        />
        <FormError message={state && !state.ok && !e ? state.error.message : null} />
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </PrimaryButton>
      </ActionForm>
      {confirm ? (
        <div className="space-y-2 rounded-xl bg-danger-tint p-3">
          <p className="text-base">
            They will be signed out of your PG and lose access right away.
          </p>
          <SecondaryButton
            className="w-full border-danger text-danger"
            disabled={removing}
            onClick={() =>
              startRemove(async () => {
                const r = await removeWarden(warden.membershipId);
                toast(r.ok ? 'Warden removed' : r.error.message, r.ok ? 'good' : 'bad');
                if (r.ok) onDone();
              })
            }
          >
            {removing ? 'Removing…' : 'Yes, remove'}
          </SecondaryButton>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirm(true)}
          className="min-h-tap text-base font-semibold text-danger"
        >
          Remove warden
        </button>
      )}
    </div>
  );
}
