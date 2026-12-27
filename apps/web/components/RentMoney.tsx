'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { formatDate, formatINR, type LocalDate, type Paise } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import { BillPill } from '@/components/RentBits';
import type { ActionResult } from '@/lib/action';
import { methodLabel } from '@/lib/payment-label';
import type { RentPayment } from '@/lib/rent-view';
import { inr, type BillState } from '@/lib/rent-words';

export type State = ActionResult<string | undefined> | null;
export type Action = (prev: State, form: FormData) => Promise<State>;

export interface BillsPreview {
  needsBillingMode: boolean;
  count: number;
  total: Paise;
  lateFees: number;
  /** Dry run (1.12): what each bill will be, before anything is saved. */
  items: { tenancyId: string; name: string; from: LocalDate; to: LocalDate; amount: Paise }[];
}

/** Shows a toast when an action succeeds and calls `onDone`. */
export function useDone(state: State, onDone?: () => void) {
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) {
      toast(state.data ?? 'Saved');
      onDone?.();
    }
  }, [state, toast, onDone]);
}
export const errorOf = (state: State) =>
  state && !state.ok && !state.fieldErrors ? state.error.message : null;
export const fieldsOf = (state: State) => (state && !state.ok ? state.fieldErrors : undefined);

export function CreateBills({ preview, action }: { preview: BillsPreview; action: Action }) {
  const [state, formAction, creating] = useActionState<State, FormData>(action, null);
  useDone(state);
  if (preview.needsBillingMode)
    return (
      <Card className="space-y-2">
        <p className="text-lg font-bold">Choose how rent months work</p>
        <p className="text-base text-ink-muted">
          Pick calendar month or joining date in PG settings first.
        </p>
        <Link href="/owner/setup" className="font-semibold text-primary">
          Open PG settings →
        </Link>
      </Card>
    );
  if (preview.count === 0 && preview.lateFees === 0) return null;
  return (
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
              <li key={`${b.tenancyId}-${b.from}`} className="flex justify-between gap-3 text-base">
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
      <ActionForm action={formAction}>
        <PrimaryButton type="submit" disabled={creating}>
          {creating ? 'Saving…' : preview.count > 0 ? 'Create bills' : 'Add late fees'}
        </PrimaryButton>
      </ActionForm>
      <FormError message={errorOf(state)} />
    </Card>
  );
}

export interface MoneyRow {
  tenancyId: string;
  name: string;
  place: string;
  /** Left on their bills and not waiting for approval. */
  due: Paise;
  waiting: Paise;
  advance: Paise;
  late: string | null;
  state: BillState | null;
}
const FILTERS = [
  ['all', 'All'],
  ['due', 'Not paid'],
  ['waiting', 'To approve'],
  ['paid', 'Paid'],
] as const;
type Filter = (typeof FILTERS)[number][0];
const SHOW = 50;

/** Everyone with their balance; a name opens their page. */
export function ResidentsMoney({ rows }: { rows: MoneyRow[] }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const is = (r: MoneyRow, f: Filter) =>
    f === 'all' ||
    (f === 'due' && r.due > 0) ||
    (f === 'waiting' && r.waiting > 0) ||
    // Someone without a bill hasn't paid anything.
    (f === 'paid' && r.due === 0 && r.waiting === 0 && (r.state !== null || r.advance > 0));
  const words = search.trim().toLowerCase();
  const found = rows.filter(
    (r) => is(r, filter) && `${r.name} ${r.place}`.toLowerCase().includes(words),
  );
  const shown = all ? found : found.slice(0, SHOW);
  return (
    <section aria-labelledby="people-h" className="space-y-2">
      <h2 id="people-h" className="text-lg font-bold text-ink">
        Residents
      </h2>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Search by name or room"
        placeholder="Name or room"
        className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
      />
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.map(([f, label]) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className="min-h-tap rounded-full border border-line bg-surface px-3 text-base font-semibold aria-pressed:border-ink aria-pressed:bg-primary-tint"
          >
            {label} {rows.filter((r) => is(r, f)).length}
          </button>
        ))}
      </div>
      <Card className="p-2">
        {found.length === 0 && <p className="p-2 text-base text-ink-muted">Nobody here.</p>}
        <ul className="divide-y divide-line">
          {shown.map((r) => (
            <li key={r.tenancyId}>
              <Link
                href={`/owner/residents/${r.tenancyId}`}
                className="flex min-h-14 items-center justify-between gap-2 rounded-xl px-2 py-2 hover:bg-ground"
              >
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold">{r.name}</span>
                  <span className="block text-sm text-ink-muted">{r.place}</span>
                  {r.late && r.due > 0 && (
                    <span className="block text-sm font-semibold text-danger">{r.late}</span>
                  )}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="num text-base font-bold">
                    {r.due > 0
                      ? inr(r.due)
                      : r.waiting > 0
                        ? inr(r.waiting)
                        : r.advance > 0
                          ? `+${inr(r.advance)}`
                          : ''}
                  </span>
                  {r.advance > 0 && r.due + r.waiting === 0 ? (
                    <span className="text-sm text-ink-muted">Paid in advance</span>
                  ) : (
                    r.state && <BillPill state={r.state} />
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      {found.length > shown.length && (
        <SecondaryButton className="w-full" onClick={() => setAll(true)}>
          Show all {found.length}
        </SecondaryButton>
      )}
    </section>
  );
}

export function Via({ lines }: { lines: string[] }) {
  return lines.map((l) => (
    <span key={l} className="block text-sm text-ink-muted">
      {l}
    </span>
  ));
}

export type EarlierPayment = RentPayment & { name: string; place: string };

/** A payment from before screenshots: received, or not. */
export function EarlierCard({ payment: p, action }: { payment: EarlierPayment; action: Action }) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const [rejecting, setRejecting] = useState(false);
  useDone(state);
  return (
    <Card id={`p-${p.id}`} className="space-y-3 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-base font-semibold">{p.name}</p>
          <p className="text-sm text-ink-muted">
            {p.place} · {methodLabel(p.method)} · {formatDate(p.paidOn)}
          </p>
          {p.reference && (
            <p className="text-sm break-all text-ink-muted">Reference {p.reference}</p>
          )}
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
            error={fieldsOf(state)?.reason}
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
        <>
          <div className="flex gap-2">
            <SecondaryButton onClick={() => setRejecting(true)}>Not received</SecondaryButton>
            <ActionForm action={formAction} className="flex-1">
              <input type="hidden" name="paymentId" value={p.id} />
              <input type="hidden" name="decision" value="confirm" />
              <PrimaryButton type="submit" disabled={pending}>
                {pending ? 'Saving…' : 'Approve'}
              </PrimaryButton>
            </ActionForm>
          </div>
          <FormError message={errorOf(state)} />
        </>
      )}
    </Card>
  );
}
