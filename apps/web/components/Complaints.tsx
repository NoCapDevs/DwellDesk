'use client';

import { useActionState, useEffect, useState } from 'react';
import { Card, PrimaryButton, SecondaryButton, Sheet, StatusPill, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import {
  CATEGORIES,
  categoryLabel,
  FIXED_SHOWN,
  STATUS_LABEL,
  type StaffComplaint,
  type TenantComplaint,
} from '@/lib/complaints';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

const tone = (s: keyof typeof STATUS_LABEL) =>
  s === 'fixed' ? 'good' : s === 'in_progress' ? 'attention' : 'warn';
const age = (hours: number) =>
  hours < 1 ? 'just now' : hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
const fe = (s: State) => (s && !s.ok ? s.fieldErrors : undefined);
const formError = (s: State) => (s && !s.ok && !s.fieldErrors ? s.error.message : null);

function useDone(state: State, onDone?: () => void) {
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) {
      toast(state.data ?? 'Saved');
      onDone?.();
    }
  }, [state, toast, onDone]);
}

function CategoryPicker({ error }: { error?: string | undefined }) {
  return (
    <fieldset>
      <legend className="mb-1 text-base font-semibold">What is it about?</legend>
      <div className="grid grid-cols-2 gap-2">
        {CATEGORIES.map(([value, label]) => (
          <label
            key={value}
            className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-line px-2 text-center text-base font-semibold has-checked:border-ink has-checked:bg-primary-tint"
          >
            <input type="radio" name="category" value={value} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
      {error && <p className="mt-1 text-base text-danger">{error}</p>}
    </fieldset>
  );
}

function NoteField({
  label,
  name = 'note',
  error,
  placeholder,
}: {
  label: string;
  name?: string;
  error?: string | undefined;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-base font-semibold">{label}</span>
      <textarea
        name={name}
        rows={3}
        maxLength={500}
        placeholder={placeholder}
        className="w-full rounded-xl border border-line bg-surface p-3 text-lg"
      />
      {error && <span className="mt-1 block text-base text-danger">{error}</span>}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Staff (warden and owner)
// ---------------------------------------------------------------------------
export function ComplaintsBoard({
  complaints,
  tenants,
  update,
  log,
  opened = null,
}: {
  complaints: StaffComplaint[];
  tenants: { tenancyId: string; label: string }[];
  update: Action;
  log: Action;
  /** Show this one straight away. */
  opened?: string | null;
}) {
  const [openId, setOpenId] = useState(opened);
  const [logging, setLogging] = useState(false);
  const open = complaints.find((c) => c.id === openId) ?? null;
  const active = complaints.filter((c) => c.status !== 'fixed');
  const fixed = complaints.filter((c) => c.status === 'fixed');

  const row = (c: StaffComplaint) => (
    <li key={c.id}>
      <button
        type="button"
        onClick={() => setOpenId(c.id)}
        className="flex min-h-14 w-full items-start justify-between gap-2 rounded-xl px-2 py-2 text-left hover:bg-ground"
      >
        <span className="min-w-0">
          <span className="block text-base font-semibold">
            {categoryLabel(c.category)} · {c.place || c.tenantName}
          </span>
          <span className="block truncate text-sm text-ink-muted">{c.note}</span>
          <span className="block text-sm text-ink-muted">
            {c.tenantName} · {age(c.hoursOpen)}
            {c.reopened > 0 ? ' · reopened' : ''}
          </span>
        </span>
        <StatusPill tone={c.status !== 'fixed' && c.hoursOpen >= 48 ? 'bad' : tone(c.status)}>
          {c.status !== 'fixed' && c.hoursOpen >= 48 ? 'Over 2 days' : STATUS_LABEL[c.status]}
        </StatusPill>
      </button>
    </li>
  );

  return (
    <>
      <PrimaryButton onClick={() => setLogging(true)} disabled={tenants.length === 0}>
        Log a complaint
      </PrimaryButton>
      {active.length === 0 ? (
        <Card>
          <p className="text-base">No open complaints.</p>
        </Card>
      ) : (
        <Card className="p-2">
          <ul>{active.map(row)}</ul>
        </Card>
      )}
      {fixed.length > 0 && (
        <details className="rounded-card border border-line bg-surface p-3">
          <summary className="min-h-tap cursor-pointer text-base font-semibold">
            Fixed ({fixed.length < FIXED_SHOWN ? fixed.length : `last ${FIXED_SHOWN}`})
          </summary>
          <ul className="mt-2">{fixed.map(row)}</ul>
        </details>
      )}

      <Sheet
        open={open !== null}
        onClose={() => setOpenId(null)}
        title={open ? categoryLabel(open.category) : ''}
      >
        {open && (
          <ComplaintSheet
            key={open.id}
            complaint={open}
            action={update}
            onDone={() => setOpenId(null)}
          />
        )}
      </Sheet>
      <Sheet open={logging} onClose={() => setLogging(false)} title="Log a complaint">
        {logging && <LogForm tenants={tenants} action={log} onDone={() => setLogging(false)} />}
      </Sheet>
    </>
  );
}

function ComplaintSheet({
  complaint: c,
  action,
  onDone,
}: {
  complaint: StaffComplaint;
  action: Action;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const [fixing, setFixing] = useState(false);
  useDone(state, onDone);
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-base text-ink-muted">
          {c.tenantName} · {c.place}
        </p>
        <p className="text-lg">{c.note}</p>
        {c.lastNote && <p className="text-base text-ink-muted">Last update: {c.lastNote}</p>}
        {c.lastVia && <p className="text-sm text-ink-muted">{c.lastVia}</p>}
        <StatusPill tone={tone(c.status)}>{STATUS_LABEL[c.status]}</StatusPill>
      </div>
      {fixing ? (
        <ActionForm action={formAction} className="space-y-3" noValidate>
          <input type="hidden" name="id" value={c.id} />
          <input type="hidden" name="status" value="fixed" />
          <TextField
            name="note"
            label="What was done?"
            placeholder="Washer replaced"
            error={fe(state)?.note}
          />
          <FormError message={formError(state)} />
          <PrimaryButton type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Mark fixed'}
          </PrimaryButton>
        </ActionForm>
      ) : (
        <div className="space-y-2">
          {c.status === 'open' && (
            <ActionForm action={formAction}>
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="status" value="in_progress" />
              <SecondaryButton type="submit" className="w-full" disabled={pending}>
                Start work
              </SecondaryButton>
            </ActionForm>
          )}
          {c.status !== 'fixed' ? (
            <PrimaryButton onClick={() => setFixing(true)}>Mark fixed</PrimaryButton>
          ) : (
            <ActionForm action={formAction}>
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="status" value="open" />
              <SecondaryButton type="submit" className="w-full" disabled={pending}>
                Reopen
              </SecondaryButton>
            </ActionForm>
          )}
          <FormError message={formError(state)} />
        </div>
      )}
    </div>
  );
}

function LogForm({
  tenants,
  action,
  onDone,
}: {
  tenants: { tenancyId: string; label: string }[];
  action: Action;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, onDone);
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <label className="block">
        <span className="mb-1 block text-base font-semibold">For</span>
        <select
          name="tenancyId"
          defaultValue=""
          className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
        >
          <option value="" disabled>
            Pick a resident
          </option>
          {tenants.map((t) => (
            <option key={t.tenancyId} value={t.tenancyId}>
              {t.label}
            </option>
          ))}
        </select>
        {fe(state)?.tenancyId && (
          <span className="mt-1 block text-base text-danger">Pick a resident</span>
        )}
      </label>
      <CategoryPicker error={fe(state)?.category} />
      <NoteField label="What is wrong?" error={fe(state)?.note} />
      <FormError message={formError(state)} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Log complaint'}
      </PrimaryButton>
    </ActionForm>
  );
}

// ---------------------------------------------------------------------------
// Tenant page
// ---------------------------------------------------------------------------
export function TenantComplaints({
  token,
  complaints,
  raise,
  reopen,
}: {
  token: string;
  complaints: TenantComplaint[];
  raise: Action;
  reopen: Action;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(raise, null);
  const [round, setRound] = useState(0);
  useDone(state, () => setRound((n) => n + 1));
  return (
    <section aria-labelledby="complaints-h" className="space-y-2">
      <h2 id="complaints-h" className="text-lg font-bold text-ink">
        Complaints
      </h2>
      <details className="rounded-card border border-line bg-surface p-4">
        <summary className="min-h-tap cursor-pointer text-base font-semibold">
          Raise a complaint
        </summary>
        <ActionForm key={round} action={formAction} className="mt-3 space-y-4" noValidate>
          <input type="hidden" name="token" value={token} />
          <CategoryPicker error={fe(state)?.category} />
          <NoteField
            label="What is wrong?"
            placeholder="Tap leaking in the bathroom"
            error={fe(state)?.note}
          />
          <FormError message={formError(state)} />
          <PrimaryButton type="submit" disabled={pending}>
            {pending ? 'Sending…' : 'Send complaint'}
          </PrimaryButton>
        </ActionForm>
      </details>
      {complaints.length > 0 && (
        <Card className="p-3">
          <ul className="space-y-3">
            {complaints.map((c) => (
              <TenantComplaintRow
                key={c.id + c.status}
                token={token}
                complaint={c}
                reopen={reopen}
              />
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

function TenantComplaintRow({
  token,
  complaint: c,
  reopen,
}: {
  token: string;
  complaint: TenantComplaint;
  reopen: Action;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(reopen, null);
  const [asking, setAsking] = useState(false);
  useDone(state);
  return (
    <li className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold">{categoryLabel(c.category)}</p>
          <p className="text-sm text-ink-muted">{c.note}</p>
          {c.staff_note && <p className="text-sm">PG: {c.staff_note}</p>}
        </div>
        <StatusPill tone={tone(c.status)}>{STATUS_LABEL[c.status]}</StatusPill>
      </div>
      {c.can_reopen &&
        (asking ? (
          <ActionForm action={formAction} className="space-y-2" noValidate>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="id" value={c.id} />
            <TextField name="note" label="What is still wrong?" error={fe(state)?.note} />
            <FormError message={formError(state)} />
            <PrimaryButton type="submit" disabled={pending}>
              Reopen
            </PrimaryButton>
          </ActionForm>
        ) : (
          <button
            type="button"
            onClick={() => setAsking(true)}
            className="min-h-tap text-base font-semibold text-primary"
          >
            Still not fixed?
          </button>
        ))}
    </li>
  );
}
