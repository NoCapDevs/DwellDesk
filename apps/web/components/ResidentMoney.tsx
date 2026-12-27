'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import {
  formatDate,
  formatINR,
  parseRupeesInput,
  type LocalDate,
  type Paise,
} from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, Sheet, StatusPill } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import { BillPill, Rows, Segments } from '@/components/RentBits';
import { errorOf, fieldsOf, useDone, Via, type Action, type State } from '@/components/RentMoney';
import type { ActionResult } from '@/lib/action';
import { changeRent, lateFeeOf, type ChangeBill, type ChangeStay } from '@/lib/change-rent';
import { monthName } from '@/lib/month';
import { methodLabel } from '@/lib/payment-label';
import type { RentBill, RentPayment, ResidentMoney } from '@/lib/rent-view';
import { billName, inr } from '@/lib/rent-words';
import { useAct } from '@/lib/use-act';
import { whenIn } from '@/lib/when';

type Done = Promise<ActionResult<string | undefined>>;
export interface ResidentActions {
  receivedCash: (invoiceId: string, left: number, amount: string) => Done;
  changeRent: (input: {
    tenancyId: string;
    billId: string | null;
    seenTotal: number;
    rent: string;
    onwards: boolean;
    removeLateFee: boolean;
  }) => Done;
  addCharge: Action;
  cancelLine: Action;
  decidePayment: Action;
}
type Open = 'cash' | 'rent' | 'charge' | { cancel: string } | { undo: RentPayment } | null;

const nameOf = (b: RentBill) => billName(b, b.lines.find((l) => !l.cancelled)?.description);

/** A resident's bills and payments on the owner's page about them, and what can be done there. */
export function ResidentBills({
  tenancyId,
  today,
  money,
  rent,
  stay,
  bills,
  actions,
}: {
  tenancyId: string;
  today: LocalDate;
  money: ResidentMoney;
  /** The monthly rent now. */
  rent: Paise | null;
  stay: ChangeStay | null;
  /** Their rent bills, for "Change rent or late fee". */
  bills: ChangeBill[];
  actions: ResidentActions;
}) {
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  // Cash the warden already recorded isn't taken twice.
  const unpaid = money.bills.filter((b) => b.left > b.cash).reverse();
  const title =
    open === 'cash'
      ? 'I received cash'
      : open === 'rent'
        ? 'Change rent or late fee'
        : open === 'charge'
          ? 'Add charge'
          : open && 'undo' in open
            ? 'Undo this payment?'
            : 'Cancel this charge?';
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {unpaid.length > 0 && (
          <PrimaryButton className="col-span-2" onClick={() => setOpen('cash')}>
            I received cash
          </PrimaryButton>
        )}
        {stay && (
          <SecondaryButton onClick={() => setOpen('rent')}>Change rent or late fee</SecondaryButton>
        )}
        <SecondaryButton className={stay ? '' : 'col-span-2'} onClick={() => setOpen('charge')}>
          Add charge
        </SecondaryButton>
      </div>

      <section aria-label="Bills" className="space-y-2">
        <h2 className="text-lg font-bold text-ink">Bills</h2>
        {money.bills.length === 0 && <p className="text-base text-ink-muted">No bills yet.</p>}
        {money.bills.map((b) => (
          <Bill key={b.id} bill={b} today={today} onCancel={(cancel) => setOpen({ cancel })} />
        ))}
      </section>

      <Payments payments={money.payments} onUndo={(undo) => setOpen({ undo })} />

      <Sheet open={open !== null} onClose={close} title={title}>
        {open === 'cash' && <CashForm bills={unpaid} save={actions.receivedCash} onDone={close} />}
        {open === 'rent' && stay && (
          <ChangeForm
            tenancyId={tenancyId}
            rent={rent}
            stay={stay}
            bills={bills}
            save={actions.changeRent}
            onDone={close}
          />
        )}
        {open === 'charge' && (
          <ChargeForm
            tenancyId={tenancyId}
            today={today}
            action={actions.addCharge}
            onDone={close}
          />
        )}
        {open !== null && typeof open === 'object' && 'undo' in open && (
          <UndoForm payment={open.undo} action={actions.decidePayment} onDone={close} />
        )}
        {open !== null && typeof open === 'object' && 'cancel' in open && (
          <CancelForm lineId={open.cancel} action={actions.cancelLine} onDone={close} />
        )}
      </Sheet>
    </>
  );
}

function Bill({
  bill: b,
  today,
  onCancel,
}: {
  bill: RentBill;
  today: LocalDate;
  onCancel: (lineId: string) => void;
}) {
  return (
    <div role="group" aria-label={nameOf(b)}>
      <Card className="space-y-1 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href={`/owner/rent/${b.id}`}
            className="flex min-h-tap items-center text-base font-semibold text-primary"
          >
            {nameOf(b)} →
          </Link>
          <BillPill state={b.state} />
        </div>
        <p className="text-sm text-ink-muted">
          {b.periodFrom && b.periodTo
            ? `${formatDate(b.periodFrom)} – ${formatDate(b.periodTo)} · `
            : ''}
          {b.left > 0 ? (b.dueDate < today ? 'was due' : 'due') : 'due'} {formatDate(b.dueDate)}
        </p>
        <ul className="text-base">
          {b.lines.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 py-0.5">
              <span className={l.cancelled ? 'text-ink-muted line-through' : ''}>
                {l.description}
              </span>
              <span className="flex items-center gap-2">
                <span className="num">{formatINR(l.amount)}</span>
                {l.amount > 0 && !l.cancelled && b.left >= l.amount && (
                  <button
                    type="button"
                    onClick={() => onCancel(l.id)}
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
        {(b.paid > 0 || b.lines.length > 1) && (
          <Rows
            rows={[
              ['Total', inr(b.total), 'total'],
              ...(b.paid > 0 && b.left > 0
                ? [
                    ['Approved', inr(b.paid)] as [string, string],
                    ['Left to pay', inr(b.left)] as [string, string],
                  ]
                : []),
            ]}
          />
        )}
      </Card>
    </div>
  );
}

function Payments({
  payments,
  onUndo,
}: {
  payments: RentPayment[];
  onUndo: (p: RentPayment) => void;
}) {
  return (
    <section aria-label="Payments" className="space-y-2">
      <h2 className="text-lg font-bold text-ink">Payments</h2>
      {payments.length === 0 ? (
        <p className="text-base text-ink-muted">No payments yet.</p>
      ) : (
        <Card className="p-3">
          <ul className="divide-y divide-line">
            {payments.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-2 py-2 text-base">
                <span className="min-w-0">
                  <b>{methodLabel(p.method)}</b>
                  <span className="block text-sm text-ink-muted">Sent {whenIn(p.sentAt)}</span>
                  {p.decidedAt && p.status === 'confirmed' && (
                    <span className="block text-sm text-ink-muted">
                      Approved {whenIn(p.decidedAt)}
                    </span>
                  )}
                  {p.status === 'rejected' && p.rejectReason && (
                    <span className="block text-sm text-ink-muted">{p.rejectReason}</span>
                  )}
                  <Via lines={p.via} />
                  {p.receiptNo && (
                    <Link
                      href={`/owner/rent/receipt/${p.id}`}
                      className="flex min-h-tap items-center font-semibold text-primary"
                    >
                      Receipt {p.receiptNo}
                    </Link>
                  )}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span
                    className={`num font-semibold ${p.status === 'rejected' ? 'text-ink-muted line-through' : ''}`}
                  >
                    {formatINR(p.amount)}
                  </span>
                  {p.status === 'confirmed' && p.method !== 'deposit' && (
                    <button
                      type="button"
                      onClick={() => onUndo(p)}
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
        </Card>
      )}
    </section>
  );
}

function CashForm({
  bills,
  save,
  onDone,
}: {
  bills: RentBill[];
  save: ResidentActions['receivedCash'];
  onDone: () => void;
}) {
  const [id, setId] = useState(bills[0]?.id ?? '');
  const [part, setPart] = useState<'full' | 'part'>('full');
  const [amount, setAmount] = useState('');
  const { busy, error, act } = useAct();
  const b = bills.find((x) => x.id === id) ?? bills[0];
  if (!b) return null;
  const most = b.left - b.cash;
  const typed = part === 'full' ? most : parseRupeesInput(amount);
  const rest = typed === null ? null : most - typed;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const value = part === 'full' ? String(most / 100) : amount;
        act(() => save(b.id, b.left, value), 'Saved and approved', onDone);
      }}
    >
      {bills.length > 1 && (
        <label className="block">
          <span className="mb-1 block text-base font-semibold">For which bill?</span>
          <select
            value={b.id}
            onChange={(e) => setId(e.target.value)}
            className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
          >
            {bills.map((x) => (
              <option key={x.id} value={x.id}>
                {nameOf(x)}, {inr(x.left - x.cash)}
              </option>
            ))}
          </select>
        </label>
      )}
      <Segments
        legend="How much?"
        name="part"
        options={[
          ['full', `All ${inr(most)}`],
          ['part', 'Part of it'],
        ]}
        value={part}
        onChange={setPart}
      />
      {part === 'part' && (
        <TextField
          name="amount"
          label="Cash you received"
          inputMode="numeric"
          leading="₹"
          autoComplete="off"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      )}
      {part === 'part' && rest !== null && rest > 0 && (
        <p className="text-base">
          <b className="num">{inr(rest)}</b> stays due. They are asked to pay it and send the
          screenshot.
        </p>
      )}
      <FormError message={error} />
      <PrimaryButton type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save and approve'}
      </PrimaryButton>
    </form>
  );
}

function ChangeForm({
  tenancyId,
  rent: now,
  stay,
  bills,
  save,
  onDone,
}: {
  tenancyId: string;
  rent: Paise | null;
  stay: ChangeStay;
  bills: ChangeBill[];
  save: ResidentActions['changeRent'];
  onDone: () => void;
}) {
  // The oldest unpaid month first: that is the one they spoke about.
  const unpaid = bills.filter((b) => b.left > 0).sort((a, b) => a.from.localeCompare(b.from));
  const [id, setId] = useState(unpaid[0]?.id ?? null);
  const [typed, setTyped] = useState(now ? String(now / 100) : '');
  const [when, setWhen] = useState<'only' | 'onwards'>('only');
  const [fee, setFee] = useState<'keep' | 'remove'>('keep');
  const { busy, error, setError, act } = useAct();

  const bill = unpaid.find((b) => b.id === id) ?? null;
  const amount = parseRupeesInput(typed);
  const rent = amount !== null && amount > 0 && amount !== now ? amount : null;
  const lateFee = bill ? lateFeeOf(bill) : 0;
  const removeLateFee = lateFee > 0 && fee === 'remove';
  const onwards = when === 'onwards' || !bill;
  const change = changeRent({
    stay,
    bills,
    billId: bill?.id ?? null,
    rent,
    onwards,
    removeLateFee,
  });
  const month = bill ? monthName(bill.from) : null;
  const paid = bill ? bill.total - bill.left : 0;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (amount === null || amount <= 0 || amount % 100 !== 0)
          return setError('Enter the monthly rent in whole rupees.');
        if (rent === null && !removeLateFee) return setError('Nothing is changed yet.');
        act(
          () =>
            save({
              tenancyId,
              billId: bill?.id ?? null,
              seenTotal: bill?.total ?? 0,
              rent: rent === null ? '' : typed,
              onwards,
              removeLateFee,
            }),
          bill ? 'Bill updated. They get one message' : 'New rent saved',
          onDone,
        );
      }}
    >
      {unpaid.length > 1 && (
        <label className="block">
          <span className="mb-1 block text-base font-semibold">Which month?</span>
          <select
            value={id ?? ''}
            onChange={(e) => {
              setId(e.target.value);
              setFee('keep');
            }}
            className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
          >
            {unpaid.map((b) => (
              <option key={b.id} value={b.id}>
                {monthName(b.from)} {b.from.slice(0, 4)}
              </option>
            ))}
          </select>
        </label>
      )}
      <TextField
        name="rent"
        label="Monthly rent"
        inputMode="numeric"
        leading="₹"
        autoComplete="off"
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          setError(null);
        }}
      />
      {bill ? (
        <Segments
          legend="From when?"
          name="when"
          options={[
            ['only', `Only ${month}`],
            ['onwards', `${month} onwards`],
          ]}
          value={when}
          onChange={setWhen}
        />
      ) : (
        <p className="text-base">
          {bills.length > 0 ? 'This month is already paid. ' : ''}
          The new rent starts
          {change.from ? ` on ${formatDate(change.from, true)}` : ' with the next bill'}.
        </p>
      )}
      {bill && lateFee > 0 && (
        <Segments
          legend={`Late fee ${inr(lateFee)}`}
          name="fee"
          options={[
            ['keep', 'Keep'],
            ['remove', 'Remove'],
          ]}
          value={fee}
          onChange={setFee}
        />
      )}
      {bill && change.newTotal !== null && (
        <Card className="p-3">
          <Rows
            label="New total"
            rows={[
              [`${month} bill now`, inr(bill.total)],
              ['New total', inr(change.newTotal), 'total'],
              ...(paid > 0 ? [['Already approved', inr(paid)] as [string, string]] : []),
            ]}
          />
          {change.newTotal < paid && (
            <p className="text-base text-danger">
              It can’t go below the {inr(paid)} already approved.
            </p>
          )}
        </Card>
      )}
      <FormError message={error} />
      <PrimaryButton
        type="submit"
        disabled={busy || (change.newTotal !== null && change.newTotal < paid)}
      >
        {busy ? 'Saving…' : 'Save'}
      </PrimaryButton>
    </form>
  );
}

function ChargeForm({
  tenancyId,
  today,
  action,
  onDone,
}: {
  tenancyId: string;
  today: LocalDate;
  action: Action;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  useDone(state, onDone);
  const fe = fieldsOf(state);
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="tenancyId" value={tenancyId} />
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
        <p className="text-base">
          {formatINR(p.amount)} · {methodLabel(p.method)} · {formatDate(p.paidOn)}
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
        {p.requestId ? ', with everything approved together' : ''}. The bill is open again after
        this.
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
