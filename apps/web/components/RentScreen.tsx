'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { formatDate, formatINR, type LocalDate, type Paise } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, Sheet, StatusPill, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import {
  RemindButton,
  TenantLinkTools,
  type PrepareReminders,
  type Reminder,
} from '@/components/Reminders';
import type { RentBill, RentPayment, RentTenant, RentView } from '@/lib/rent-view';
import { methodLabel } from '@/lib/payment-label';
import { lateText } from '@/lib/rent-owed';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

export interface RentActions {
  createBills: Action;
  recordPayment: Action;
  decidePayment: Action;
  addCharge: Action;
  cancelLine: Action;
  prepareReminders: PrepareReminders;
  newTenantLink: (tenancyId: string) => Promise<ActionResult<Reminder[]>>;
}

export interface BillsPreview {
  needsBillingMode: boolean;
  count: number;
  total: Paise;
  lateFees: number;
  /** Dry run (1.12): what each bill will be, before anything is saved. */
  items: { tenancyId: string; name: string; from: LocalDate; to: LocalDate; amount: Paise }[];
}

/** Shows a toast when an action succeeds and calls `onDone`. */
function useDone(state: State, onDone?: () => void) {
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) {
      toast(state.data ?? 'Saved');
      onDone?.();
    }
  }, [state, toast, onDone]);
}

const errorOf = (state: State) =>
  state && !state.ok && !state.fieldErrors ? state.error.message : null;
const fieldsOf = (state: State) => (state && !state.ok ? state.fieldErrors : undefined);

function billTitle(b: RentBill): string {
  if (b.kind === 'rent' && b.periodFrom && b.periodTo) {
    return `Rent ${formatDate(b.periodFrom)} – ${formatDate(b.periodTo)}`;
  }
  if (b.kind === 'deposit') return 'Security deposit';
  return b.kind === 'opening' ? 'Earlier dues' : (b.lines[0]?.description ?? 'Charge');
}

export function RentScreen({
  view,
  preview,
  today,
  actions,
}: {
  view: RentView;
  preview: BillsPreview;
  today: LocalDate;
  actions: RentActions;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = view.tenants.find((t) => t.tenancyId === openId) ?? null;
  const owing = view.tenants.filter((t) => t.due > 0);
  const [createState, createAction, creating] = useActionState<State, FormData>(
    actions.createBills,
    null,
  );
  useDone(createState);

  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ['Collected this month', view.collectedThisMonth],
            ['Still due', view.totalDue],
            ['Late', view.overdue],
          ] as const
        ).map(([label, n]) => (
          <Card key={label} className="p-3 text-center">
            <p className="num text-lg font-bold text-ink">{formatINR(n)}</p>
            <p className="text-sm text-ink-muted">{label}</p>
          </Card>
        ))}
      </div>

      {view.cashWithWardens.length > 0 && (
        <section aria-labelledby="warden-cash-h">
          <Card className="space-y-1 p-3">
            <h2 id="warden-cash-h" className="text-base font-bold text-ink">
              Cash with warden
            </h2>
            {view.cashWithWardens.map((w) => (
              <p key={w.id} className="flex justify-between gap-2 text-base">
                <span>
                  {w.name} · {w.count} {w.count === 1 ? 'entry' : 'entries'}
                </span>
                <span className="num font-bold">{formatINR(w.amount)}</span>
              </p>
            ))}
            <p className="text-sm text-ink-muted">Written down by them, waiting for your OK.</p>
          </Card>
        </section>
      )}

      {preview.needsBillingMode ? (
        <Card className="space-y-2">
          <p className="text-lg font-bold">Choose how rent months work</p>
          <p className="text-base text-ink-muted">
            Pick calendar month or joining date in PG settings first.
          </p>
          <a href="/owner/setup" className="font-semibold text-primary">
            Open PG settings →
          </a>
        </Card>
      ) : (
        (preview.count > 0 || preview.lateFees > 0) && (
          <Card className="space-y-3">
            <div>
              <p className="text-lg font-bold">
                {preview.count > 0 ? 'Bills ready' : 'Late fees to add'}
              </p>
              <p className="text-base text-ink-muted">
                {preview.count > 0 &&
                  `${preview.count} ${preview.count === 1 ? 'bill' : 'bills'}, ${formatINR(preview.total)}`}
                {preview.count > 0 && preview.lateFees > 0 && ' · '}
                {preview.lateFees > 0 &&
                  `${preview.lateFees} late ${preview.lateFees === 1 ? 'fee' : 'fees'}`}
              </p>
            </div>
            {preview.items.length > 0 && (
              <details className="rounded-xl border border-line p-3">
                <summary className="min-h-tap cursor-pointer text-base font-semibold">
                  See each bill before creating
                </summary>
                <ul className="mt-2 space-y-1.5" data-testid="bills-preview">
                  {preview.items.map((b) => (
                    <li
                      key={`${b.tenancyId}-${b.from}`}
                      className="flex justify-between gap-3 text-base"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{b.name}</span>
                        <span className="block text-sm text-ink-muted">
                          {formatDate(b.from)} – {formatDate(b.to)}
                        </span>
                      </span>
                      <span className="num shrink-0 font-semibold">{formatINR(b.amount)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-sm text-ink-muted">
                  Nothing is saved until you press Create bills.
                </p>
              </details>
            )}
            <ActionForm action={createAction}>
              <PrimaryButton type="submit" disabled={creating}>
                {creating ? 'Saving…' : preview.count > 0 ? 'Create bills' : 'Add late fees'}
              </PrimaryButton>
            </ActionForm>
            <FormError message={errorOf(createState)} />
          </Card>
        )
      )}

      {view.pending.length > 0 && (
        <section aria-labelledby="pending-h" className="space-y-2">
          <h2 id="pending-h" className="text-lg font-bold text-ink">
            Waiting for your OK
          </h2>
          {view.pending.map((p) => (
            <PendingCard key={p.id} payment={p} action={actions.decidePayment} />
          ))}
        </section>
      )}

      <section aria-labelledby="owes-h" className="space-y-2">
        <h2 id="owes-h" className="text-lg font-bold text-ink">
          Who owes
        </h2>
        {owing.length === 0 ? (
          <Card>
            <p className="text-base">Nobody owes anything right now.</p>
          </Card>
        ) : (
          <Card className="p-2">
            <ul>
              {owing.map((t) => {
                const late = lateText(t.oldestDue, today);
                const isLate = t.oldestDue !== null && t.oldestDue < today;
                return (
                  <li key={t.tenancyId}>
                    <button
                      type="button"
                      onClick={() => setOpenId(t.tenancyId)}
                      className="flex min-h-14 w-full items-center justify-between gap-2 rounded-xl px-2 text-left hover:bg-ground"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-base font-semibold">{t.name}</span>
                        <span className="block text-sm text-ink-muted">{t.place}</span>
                      </span>
                      <span className="text-right">
                        <span className="num block text-base font-bold">{formatINR(t.due)}</span>
                        {late && <StatusPill tone={isLate ? 'bad' : 'warn'}>{late}</StatusPill>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </section>

      {owing.length > 0 && (
        <RemindButton
          tenancyIds={owing.map((t) => t.tenancyId)}
          prepare={actions.prepareReminders}
          label={`Remind all ${owing.length} on WhatsApp`}
        />
      )}

      <AllTenants tenants={view.tenants.filter((t) => t.due === 0)} onOpen={setOpenId} />

      <Sheet open={open !== null} onClose={() => setOpenId(null)} title={open?.name ?? ''}>
        {open && <TenantMoney key={open.tenancyId} tenant={open} today={today} actions={actions} />}
      </Sheet>
    </>
  );
}

function AllTenants({ tenants, onOpen }: { tenants: RentTenant[]; onOpen: (id: string) => void }) {
  if (tenants.length === 0) return null;
  return (
    <details className="rounded-card border border-line bg-surface p-3">
      <summary className="min-h-tap cursor-pointer text-base font-semibold">
        Paid up ({tenants.length})
      </summary>
      <ul className="mt-2">
        {tenants.map((t) => (
          <li key={t.tenancyId}>
            <button
              type="button"
              onClick={() => onOpen(t.tenancyId)}
              className="flex min-h-12 w-full items-center justify-between rounded-xl px-2 text-left hover:bg-ground"
            >
              <span>
                <span className="block text-base">{t.name}</span>
                <span className="block text-sm text-ink-muted">{t.place}</span>
              </span>
              {t.advance > 0 && <StatusPill tone="good">Advance {formatINR(t.advance)}</StatusPill>}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Via({ lines }: { lines: string[] }) {
  return lines.map((l) => (
    <span key={l} className="block text-sm text-ink-muted">
      {l}
    </span>
  ));
}

function PendingCard({ payment: p, action }: { payment: RentPayment; action: Action }) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const [rejecting, setRejecting] = useState(false);
  useDone(state);
  const fe = fieldsOf(state);
  return (
    <Card id={`p-${p.id}`} className="space-y-3 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-base font-semibold">{p.tenantName}</p>
          <p className="text-sm text-ink-muted">
            {p.place} · {methodLabel(p.method, p.upiRef)} · {formatDate(p.paidOn)}
          </p>
          <p className="text-sm text-ink-muted">
            {p.recordedRole === 'warden' ? 'Entered by your warden' : 'Sent by the resident'}
            {p.note ? ` · “${p.note}”` : ''}
          </p>
          <Via lines={p.via} />
        </div>
        <p className="num text-lg font-bold">{formatINR(p.amount)}</p>
      </div>
      {rejecting ? (
        <ActionForm action={formAction} className="space-y-2" noValidate>
          <input type="hidden" name="paymentId" value={p.id} />
          <input type="hidden" name="decision" value="reject" />
          <TextField
            name="reason"
            label="Why isn’t it accepted?"
            placeholder="Not in the bank"
            error={fe?.reason}
          />
          <FormError message={errorOf(state)} />
          <div className="flex gap-2">
            <SecondaryButton onClick={() => setRejecting(false)}>Back</SecondaryButton>
            <PrimaryButton type="submit" disabled={pending}>
              Not received
            </PrimaryButton>
          </div>
        </ActionForm>
      ) : (
        <div className="flex gap-2">
          <SecondaryButton onClick={() => setRejecting(true)}>Not received</SecondaryButton>
          <ActionForm action={formAction} className="flex-1">
            <input type="hidden" name="paymentId" value={p.id} />
            <input type="hidden" name="decision" value="confirm" />
            <PrimaryButton type="submit" disabled={pending}>
              {pending ? 'Saving…' : 'Confirm'}
            </PrimaryButton>
          </ActionForm>
        </div>
      )}
      {rejecting ? null : <FormError message={errorOf(state)} />}
    </Card>
  );
}

type Mode = 'view' | 'pay' | 'charge' | { cancel: string } | { undo: RentPayment };

function TenantMoney({
  tenant: t,
  today,
  actions,
}: {
  tenant: RentTenant;
  today: LocalDate;
  actions: RentActions;
}) {
  const [mode, setMode] = useState<Mode>('view');
  const back = () => setMode('view');

  if (mode === 'pay')
    return <PaymentForm tenant={t} today={today} action={actions.recordPayment} onDone={back} />;
  if (mode === 'charge')
    return <ChargeForm tenant={t} today={today} action={actions.addCharge} onDone={back} />;
  if (typeof mode === 'object') {
    return 'undo' in mode ? (
      <UndoForm payment={mode.undo} action={actions.decidePayment} onDone={back} />
    ) : (
      <CancelForm lineId={mode.cancel} action={actions.cancelLine} onDone={back} />
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-base text-ink-muted">{t.place}</p>
        <p className="text-2xl font-bold">
          {t.due > 0
            ? `${formatINR(t.due)} due`
            : t.advance > 0
              ? `Advance ${formatINR(t.advance)}`
              : 'Paid up'}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <PrimaryButton onClick={() => setMode('pay')}>Record payment</PrimaryButton>
        <SecondaryButton onClick={() => setMode('charge')}>Add charge</SecondaryButton>
      </div>
      {t.due > 0 && (
        <RemindButton
          tenancyIds={[t.tenancyId]}
          prepare={actions.prepareReminders}
          label="Remind on WhatsApp"
        />
      )}
      <TenantLinkTools
        tenancyId={t.tenancyId}
        prepare={actions.prepareReminders}
        renew={actions.newTenantLink}
      />

      <section aria-label="Bills" className="space-y-2">
        <h3 className="text-base font-bold">Bills</h3>
        {t.bills.length === 0 && <p className="text-base text-ink-muted">No bills yet.</p>}
        {t.bills.map((b) => (
          <Card key={b.id} className="space-y-1 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-base font-semibold">{billTitle(b)}</p>
              <StatusPill tone={b.outstanding === 0 ? 'good' : b.dueDate < today ? 'bad' : 'warn'}>
                {b.outstanding === 0
                  ? 'Paid'
                  : b.paid > 0
                    ? `${formatINR(b.outstanding)} left`
                    : `Due ${formatDate(b.dueDate)}`}
              </StatusPill>
            </div>
            <ul className="text-sm">
              {b.lines.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 py-0.5">
                  <span className={l.cancelled ? 'text-ink-muted line-through' : ''}>
                    {l.description}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="num">{formatINR(l.amount)}</span>
                    {l.kind !== 'credit' && !l.cancelled && (
                      <button
                        type="button"
                        onClick={() => setMode({ cancel: l.id })}
                        className="min-h-tap px-1 text-sm font-semibold text-danger"
                        aria-label={`Cancel ${l.description}`}
                      >
                        Cancel
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </section>

      <section aria-label="Payments" className="space-y-2">
        <h3 className="text-base font-bold">Payments</h3>
        {t.payments.length === 0 && <p className="text-base text-ink-muted">No payments yet.</p>}
        <ul className="space-y-1">
          {t.payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 text-base">
              <span>
                {formatDate(p.paidOn)} · {methodLabel(p.method, p.upiRef)}
                {p.status === 'rejected' && p.rejectReason ? (
                  <span className="block text-sm text-ink-muted">{p.rejectReason}</span>
                ) : null}
                <Via lines={p.via} />
                {p.receiptNo && (
                  <Link
                    href={`/owner/rent/receipt/${p.id}`}
                    className="block text-sm font-semibold text-primary"
                  >
                    Receipt {p.receiptNo}
                  </Link>
                )}
              </span>
              <span className="flex items-center gap-2">
                <span
                  className={`num ${p.status === 'rejected' ? 'text-ink-muted line-through' : ''}`}
                >
                  {formatINR(p.amount)}
                </span>
                {p.status === 'confirmed' && p.method !== 'deposit' && (
                  <button
                    type="button"
                    onClick={() => setMode({ undo: p })}
                    className="min-h-tap px-1 text-sm font-semibold text-danger"
                    aria-label={`Undo ${formatINR(p.amount)}, ${formatDate(p.paidOn)}`}
                  >
                    Undo
                  </button>
                )}
                {p.status === 'pending' && <StatusPill tone="warn">Waiting</StatusPill>}
                {p.status === 'rejected' && <StatusPill tone="bad">Not received</StatusPill>}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function MethodPicker({
  value,
  onChange,
}: {
  value: 'cash' | 'upi';
  onChange: (v: 'cash' | 'upi') => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-base font-semibold">How was it paid?</legend>
      <div className="grid grid-cols-2 gap-2">
        {(['cash', 'upi'] as const).map((m) => (
          <label
            key={m}
            className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-line text-base font-semibold has-checked:border-ink has-checked:bg-primary-tint"
          >
            <input
              type="radio"
              name="method"
              value={m}
              checked={value === m}
              onChange={() => onChange(m)}
              className="sr-only"
            />
            {m === 'cash' ? 'Cash' : 'UPI'}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function PaymentForm({
  tenant,
  tenants,
  today,
  action,
  onDone,
  submitLabel = 'Save payment',
}: {
  tenant?: { tenancyId: string; due?: Paise };
  tenants?: { tenancyId: string; label: string }[];
  today: LocalDate;
  action: Action;
  onDone?: () => void;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  useDone(state, onDone);
  const fe = fieldsOf(state);
  const suggested = tenant?.due && tenant.due > 0 ? String(tenant.due / 100) : undefined;
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      {tenant ? (
        <input type="hidden" name="tenancyId" value={tenant.tenancyId} />
      ) : (
        <label className="block">
          <span className="mb-1 block text-base font-semibold">Resident</span>
          <select
            name="tenancyId"
            defaultValue=""
            className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
          >
            <option value="" disabled>
              Pick a resident
            </option>
            {tenants?.map((t) => (
              <option key={t.tenancyId} value={t.tenancyId}>
                {t.label}
              </option>
            ))}
          </select>
          {fe?.tenancyId && (
            <span className="mt-1 block text-base text-danger">Pick a resident</span>
          )}
        </label>
      )}
      <TextField
        name="amount"
        label="Amount received"
        inputMode="decimal"
        leading="₹"
        placeholder="0"
        defaultValue={suggested}
        error={fe?.amount}
      />
      <MethodPicker value={method} onChange={setMethod} />
      {method === 'upi' && (
        <TextField
          name="upiRef"
          label="UPI reference number"
          hint="12 digits, shown in the payment app"
          inputMode="numeric"
          autoComplete="off"
          error={fe?.upiRef}
        />
      )}
      <TextField
        name="paidOn"
        label="Paid on"
        type="date"
        defaultValue={today}
        max={today}
        error={fe?.paidOn}
      />
      <TextField name="note" label="Note (optional)" autoComplete="off" error={fe?.note} />
      <FormError message={errorOf(state)} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Saving…' : submitLabel}
      </PrimaryButton>
    </ActionForm>
  );
}

function ChargeForm({
  tenant,
  today,
  action,
  onDone,
}: {
  tenant: RentTenant;
  today: LocalDate;
  action: Action;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, onDone);
  const fe = fieldsOf(state);
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="tenancyId" value={tenant.tenancyId} />
      <TextField
        name="description"
        label="What is it for?"
        placeholder="Electricity, key, laundry…"
        error={fe?.description}
      />
      <TextField
        name="amount"
        label="Amount"
        inputMode="numeric"
        leading="₹"
        placeholder="0"
        error={fe?.amount}
      />
      <TextField
        name="dueDate"
        label="Due on"
        type="date"
        defaultValue={today}
        error={fe?.dueDate}
      />
      <FormError message={errorOf(state)} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Adding…' : 'Add charge'}
      </PrimaryButton>
    </ActionForm>
  );
}

/** A confirmed payment that was wrong: it stays on record, and no longer counts as paid. */
function UndoForm({
  payment: p,
  action,
  onDone,
}: {
  payment: RentPayment;
  action: Action;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, onDone);
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="paymentId" value={p.id} />
      <input type="hidden" name="decision" value="reject" />
      <div>
        <p className="text-lg font-bold">Undo this payment?</p>
        <p className="text-base">
          {formatINR(p.amount)} · {methodLabel(p.method, p.upiRef)} · {formatDate(p.paidOn)}
        </p>
      </div>
      <p className="text-base">
        It will no longer count as paid
        {p.receiptNo && (
          <>
            , and receipt <span className="whitespace-nowrap">{p.receiptNo}</span> will say
            Cancelled
          </>
        )}
        . If only the amount was wrong, record the right one after this.
      </p>
      <TextField
        name="reason"
        label="Why?"
        placeholder="Wrong amount"
        error={fieldsOf(state)?.reason}
      />
      <FormError message={errorOf(state)} />
      <div className="grid grid-cols-2 gap-2">
        <SecondaryButton onClick={onDone}>Back</SecondaryButton>
        <PrimaryButton type="submit" disabled={pending}>
          Undo payment
        </PrimaryButton>
      </div>
    </ActionForm>
  );
}

function CancelForm({
  lineId,
  action,
  onDone,
}: {
  lineId: string;
  action: Action;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, onDone);
  const fe = fieldsOf(state);
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="lineId" value={lineId} />
      <p className="text-base">The charge stays on record with a cancellation next to it.</p>
      <TextField
        name="reason"
        label="Why cancel it?"
        placeholder="Waived this once"
        error={fe?.reason}
      />
      <FormError message={errorOf(state)} />
      <div className="grid grid-cols-2 gap-2">
        <SecondaryButton onClick={onDone}>Back</SecondaryButton>
        <PrimaryButton type="submit" disabled={pending}>
          Cancel charge
        </PrimaryButton>
      </div>
    </ActionForm>
  );
}
