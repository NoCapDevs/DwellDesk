'use client';

import { useState } from 'react';
import { formatDate, parseRupeesInput } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, Sheet } from '@dwelldesk/ui';
import { FormError, TextField } from '@/components/fields';
import { BillPill, Segments } from '@/components/RentBits';
import type { ActionResult } from '@/lib/action';
import type { WardenBill, WardenDesk } from '@/lib/rent-desk';
import { billName, firstName, FLAG, inr } from '@/lib/rent-words';
import { useAct } from '@/lib/use-act';
import { whenIn } from '@/lib/when';

type Done = Promise<ActionResult<string | undefined>>;
export interface DeskActions {
  record: (invoiceId: string, amount: string, was: number) => Done;
  reply: (requestId: string, note: string, closed: boolean, total: string | null) => Done;
}
const placeOf = (b: { room: string | null; bed?: string | null }) =>
  b.room ? `Room ${b.room}${b.bed ? ` · ${b.bed}` : ''}` : 'Moved out';

/** Cash and flags, one resident at a time. No totals and no screenshots here, ever (rule 2). */
export function RentDeskWarden({ desk, actions }: { desk: WardenDesk; actions: DeskActions }) {
  const [open, setOpen] = useState<WardenBill | 'pick' | null>(null);
  const flagged = desk.bills.filter((b) => b.flag);
  const toAnswer = flagged.filter((b) => b.flag!.reply === null);
  const answered = flagged.filter((b) => b.flag!.reply !== null);
  const claimed = desk.bills.filter((b) => b.claimed && b.cash === 0 && !b.flag);
  const disputed = desk.bills.filter((b) => b.disputed && !b.flag);
  const others = desk.bills.filter((b) => b.left > 0 && !b.flag);
  const close = () => setOpen(null);
  return (
    <>
      <PrimaryButton onClick={() => setOpen('pick')}>Record cash</PrimaryButton>

      {toAnswer.length > 0 && (
        <Group id="flags" title={`Flagged by the owner · ${toAnswer.length}`}>
          {toAnswer.map((b) => (
            <FlagCard key={b.invoice_id} bill={b} reply={actions.reply} />
          ))}
        </Group>
      )}

      {claimed.length > 0 && (
        <Group id="claims" title="Did you get this cash?">
          {claimed.map((b) => (
            <Card
              key={b.invoice_id}
              id={`b-${b.invoice_id}`}
              className="scroll-mt-20 space-y-3 p-3"
            >
              <Head bill={b} />
              <p className="text-base">
                {firstName(b.name)} says they paid cash for {billName(b.bill)}, {inr(b.left)}.
              </p>
              <PrimaryButton onClick={() => setOpen(b)}>Yes, record it</PrimaryButton>
              <p className="text-sm text-ink-muted">
                Didn’t get it? Speak to {firstName(b.name)}. The owner sees that you haven’t
                recorded it.
              </p>
            </Card>
          ))}
        </Group>
      )}

      {disputed.length > 0 && (
        <Group id="disputes" title="They say the cash is wrong">
          {disputed.map((b) => (
            <Card
              key={b.invoice_id}
              id={`b-${b.invoice_id}`}
              className="scroll-mt-20 space-y-3 p-3"
            >
              <Head bill={b} />
              <p className="text-base">
                You recorded {inr(b.cash)}. {firstName(b.name)} says that is wrong.
              </p>
              <SecondaryButton className="w-full" onClick={() => setOpen(b)}>
                Correct the cash
              </SecondaryButton>
            </Card>
          ))}
        </Group>
      )}

      {answered.length > 0 && (
        <Group id="answered" title="You replied, the owner is checking">
          {answered.map((b) => (
            <Card
              key={b.invoice_id}
              id={`b-${b.invoice_id}`}
              className="scroll-mt-20 space-y-1 p-3"
            >
              <Head bill={b} />
              <p className="text-base break-words">
                {b.flag!.closed ? 'Closed' : 'Not yet closed'}: {b.flag!.reply}
              </p>
            </Card>
          ))}
        </Group>
      )}

      {desk.holding.length > 0 && (
        <Group id="holding" title="Cash you are holding">
          <Card className="p-3">
            <ul className="divide-y divide-line">
              {desk.holding.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-2 py-2 text-base">
                  <span className="min-w-0">
                    <b className="block truncate">{h.name}</b>
                    <span className="block text-sm text-ink-muted">
                      {placeOf(h)} · {formatDate(h.on)}
                    </span>
                  </span>
                  <span className="num shrink-0 font-bold">{inr(h.amount)}</span>
                </li>
              ))}
            </ul>
            <p className="pt-2 text-sm text-ink-muted">
              Give it to the owner. It leaves this list when they approve it.
            </p>
          </Card>
        </Group>
      )}

      <Group id="unpaid" title="Rent not finished">
        <Card className="p-3">
          {others.length === 0 ? (
            <p className="text-base">
              {desk.bills.some((b) => b.left > 0) ? 'No other bills.' : 'Every bill is paid.'}
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {others.map((b) => (
                <li key={b.invoice_id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <b className="block truncate text-base">{b.name}</b>
                    <span className="block text-sm text-ink-muted">
                      {placeOf(b)} · {billName(b.bill)}
                    </span>
                    {b.cash > 0 && (
                      <button
                        type="button"
                        onClick={() => setOpen(b)}
                        className="min-h-tap text-left text-base font-semibold text-primary"
                      >
                        Correct the {inr(b.cash)} cash
                      </button>
                    )}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="num text-base font-bold">
                      {inr(b.due > 0 ? b.due : b.left)}
                    </span>
                    <BillPill state={b.state} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </Group>

      <Sheet
        open={open !== null}
        onClose={close}
        title={open && open !== 'pick' && open.cash > 0 ? 'Correct the cash' : 'Record cash'}
      >
        {open && (
          <CashEntry
            key={open === 'pick' ? 'pick' : open.invoice_id}
            // A flagged one is answered with a reply, where the cash is entered too.
            bills={open === 'pick' ? others.filter((b) => b.cash === 0) : [open]}
            fixed={open === 'pick' ? null : open}
            record={actions.record}
            onDone={close}
          />
        )}
      </Sheet>
    </>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 space-y-2">
      <h2 id={`${id}-h`} className="text-lg font-bold text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Head({ bill: b }: { bill: WardenBill }) {
  return (
    <div>
      <b className="block text-base">{b.name}</b>
      <span className="block text-sm text-ink-muted">
        {placeOf(b)} · {billName(b.bill)} {inr(b.total)}
      </span>
    </div>
  );
}

function CashEntry({
  bills,
  fixed,
  record,
  onDone,
}: {
  bills: WardenBill[];
  fixed: WardenBill | null;
  record: DeskActions['record'];
  onDone: () => void;
}) {
  const [id, setId] = useState(fixed?.invoice_id ?? '');
  const b = bills.find((x) => x.invoice_id === id) ?? null;
  const correcting = (b?.cash ?? 0) > 0;
  const [part, setPart] = useState<'full' | 'part'>(
    fixed && fixed.cash > 0 && fixed.cash < fixed.left ? 'part' : 'full',
  );
  const [amount, setAmount] = useState(fixed && fixed.cash > 0 ? String(fixed.cash / 100) : '');
  const { busy, error, setError, act } = useAct();
  const typed = parseRupeesInput(amount);
  const rest = b && part === 'part' && typed !== null ? b.left - typed : null;
  if (bills.length === 0) return <p className="text-base">Every bill has its payment.</p>;
  const save = (value: string, done: string) =>
    b && act(() => record(b.invoice_id, value, b.cash), done, onDone);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!b) return setError('Pick a resident');
        save(part === 'full' ? String(b.left / 100) : amount, 'Sent to the owner');
      }}
    >
      {fixed ? (
        <Head bill={fixed} />
      ) : (
        <label className="block">
          <span className="mb-1 block text-base font-semibold">Who gave you cash?</span>
          <select
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              setError(null);
            }}
            className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
          >
            <option value="" disabled>
              Pick a resident
            </option>
            {[...bills]
              .sort((x, y) => x.name.localeCompare(y.name))
              .map((x) => (
                <option key={x.invoice_id} value={x.invoice_id}>
                  {x.name} · {placeOf(x)} · {billName(x.bill)}
                </option>
              ))}
          </select>
        </label>
      )}
      {b && (
        <>
          <Segments
            legend={`${billName(b.bill)}, ${inr(b.left)} left`}
            name="part"
            options={[
              ['full', 'Full amount'],
              ['part', 'Part of it'],
            ]}
            value={part}
            onChange={setPart}
          />
          {part === 'full' ? (
            <p className="text-base">
              Cash you got: <b className="num">{inr(b.left)}</b>
            </p>
          ) : (
            <TextField
              name="amount"
              label="Cash you got"
              inputMode="numeric"
              leading="₹"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
          {rest !== null && rest > 0 && (
            <p className="text-base">
              <b className="num">{inr(rest)}</b> is left. {firstName(b.name)} is asked to pay it and
              send the screenshot.
            </p>
          )}
        </>
      )}
      <FormError message={error} />
      <PrimaryButton type="submit" disabled={busy}>
        {busy ? 'Sending…' : 'Send to owner'}
      </PrimaryButton>
      {correcting && (
        <button
          type="button"
          disabled={busy}
          onClick={() => save('0', 'Cash entry removed')}
          className="min-h-tap w-full text-base font-semibold text-danger"
        >
          Remove it: I got no cash
        </button>
      )}
    </form>
  );
}

function FlagCard({ bill: b, reply }: { bill: WardenBill; reply: DeskActions['reply'] }) {
  const f = b.flag!;
  const [note, setNote] = useState('');
  const [closed, setClosed] = useState<'yes' | 'no' | null>(null);
  const [cash, setCash] = useState('');
  const { busy, error, setError, act } = useAct();
  // More cash was taken, or (a wrong entry) the right amount in place of the old one.
  const correcting = b.disputed || f.reason === 'cash_wrong';
  const typed = parseRupeesInput(cash);
  const total =
    cash.trim() === ''
      ? null
      : correcting
        ? cash
        : typed === null
          ? cash
          : String((b.cash + typed) / 100);
  return (
    <Card id={`b-${b.invoice_id}`} className="scroll-mt-20 space-y-3 p-3">
      <Head bill={b} />
      <p className="text-base break-words">
        <b>{FLAG[f.reason]}</b>
        {f.note && <span className="block">{f.note}</span>}
        <span className="block text-sm text-ink-muted">{whenIn(f.at)}</span>
      </p>
      {b.cash > 0 && (
        <p className="text-base">
          Cash recorded: <b className="num">{inr(b.cash)}</b>
        </p>
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim() === '') return setError('Write what happened');
          if (closed === null) return setError('Choose Closed or Not yet');
          act(() => reply(f.request_id, note, closed === 'yes', total), 'Sent to the owner');
        }}
      >
        <label className="block">
          <span className="mb-1 block text-base font-semibold">
            What did {firstName(b.name)} say?
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={3}
            className="w-full rounded-xl border border-line bg-surface p-3 text-lg"
          />
        </label>
        <TextField
          name="cash"
          label={correcting ? 'Right cash amount (optional)' : 'More cash you took (optional)'}
          inputMode="numeric"
          leading="₹"
          autoComplete="off"
          value={cash}
          onChange={(e) => setCash(e.target.value)}
        />
        <Segments
          legend="Is it settled?"
          name={`closed-${b.invoice_id}`}
          options={[
            ['yes', 'Closed'],
            ['no', 'Not yet'],
          ]}
          value={closed}
          onChange={setClosed}
        />
        <FormError message={error} />
        <PrimaryButton type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send to owner'}
        </PrimaryButton>
      </form>
    </Card>
  );
}
