'use client';

import { useState } from 'react';
import { Card, PrimaryButton, SecondaryButton, Sheet } from '@dwelldesk/ui';
import { FormError, TextField } from '@/components/fields';
import { Notice } from '@/components/RentBits';
import type { ActionResult } from '@/lib/action';
import type { RentRequest } from '@/lib/rent-desk';
import { FLAG, FLAG_REASONS, inr, type FlagReason } from '@/lib/rent-words';
import { useAct } from '@/lib/use-act';

interface Seen {
  requestId: string;
  version: number;
}
type Done = Promise<ActionResult<string | undefined>>;
export interface CheckActions {
  approve: (on: Seen, left: number, cashOnly: boolean) => Done;
  flag: (on: Seen, reason: string, note: string) => Done;
  unflag: (on: Seen) => Done;
  askAgain: (on: Seen, reason: string) => Done;
  viewProofs: (requestId: string) => Promise<ActionResult<string[]>>;
}

/** The screenshots, opened on request: every opening is written down. */
export function Screenshots({
  requestId,
  count,
  view,
}: {
  requestId: string;
  count: number;
  view: CheckActions['viewProofs'];
}) {
  const { busy, error, setError, act } = useAct();
  const [urls, setUrls] = useState<string[]>([]);
  const what = count === 1 ? 'the screenshot' : `the ${count} screenshots`;
  return (
    <Card className="space-y-3">
      {urls.length === 0 ? (
        <PrimaryButton
          disabled={busy}
          onClick={() => act(() => view(requestId), 'Opened for 5 minutes', setUrls)}
        >
          {busy ? 'Opening…' : `Open ${what}`}
        </PrimaryButton>
      ) : (
        urls.map((u, i) => (
          <a key={u} href={u} target="_blank" rel="noreferrer" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private link that ends after 5 minutes */}
            <img
              src={u}
              alt={`Payment screenshot ${i + 1}`}
              referrerPolicy="no-referrer"
              onError={() => {
                setUrls([]);
                setError('The link has ended. Open it again.');
              }}
              className="mx-auto max-h-[70vh] rounded-xl border border-line"
            />
          </a>
        ))
      )}
      <FormError message={error} />
      <p className="text-sm text-ink-muted">
        Match it with your bank or UPI app: DwellDesk can’t read it. Each opening is recorded.
      </p>
    </Card>
  );
}

/** Approve, flag, ask again. What the buttons may do is checked again by the database. */
export function BillDecision({
  request: r,
  left,
  resident,
  hasWarden,
  warden,
  actions,
}: {
  request: RentRequest;
  left: number;
  /** First name. */
  resident: string;
  hasWarden: boolean;
  warden: string;
  actions: CheckActions;
}) {
  const [sheet, setSheet] = useState<'flag' | 'again' | null>(null);
  const { busy, error, act } = useAct();
  const on = { requestId: r.id, version: r.version };
  const held = r.disputed && hasWarden;
  const full = r.rest === 0 || r.screenshots > 0 || r.claimed;
  const cash = Math.min(r.cash, left);
  const cashAlone = cash > 0 && r.rest > 0 && (r.asked || r.flag !== null || !full);
  const approve = (cashOnly: boolean) =>
    act(
      () => actions.approve(on, left, cashOnly),
      cashOnly
        ? `${inr(cash)} cash approved. ${inr(r.rest)} is still due`
        : 'Approved. Paid in full',
    );
  const alone = r.flag !== null && !hasWarden;
  return (
    <div className="space-y-3">
      {held && (
        <Notice tone="warn">
          {r.flag
            ? `You can approve after ${warden} replies.`
            : `Flag it, so ${warden} can check the cash. You can approve after the reply.`}
        </Notice>
      )}
      <FormError message={error} />
      {full && (
        <PrimaryButton disabled={busy || held} onClick={() => approve(false)}>
          {busy
            ? 'Saving…'
            : left === 0
              ? 'Close this payment'
              : `${alone ? 'Unflag and approve' : 'Approve'} ${inr(left)}`}
        </PrimaryButton>
      )}
      {cashAlone &&
        (full ? (
          <SecondaryButton className="w-full" disabled={busy || held} onClick={() => approve(true)}>
            Approve only the {inr(cash)} cash
          </SecondaryButton>
        ) : (
          <PrimaryButton disabled={busy || held} onClick={() => approve(true)}>
            Approve the {inr(cash)} cash
          </PrimaryButton>
        ))}
      <div className="grid grid-cols-2 gap-2">
        {(r.flag === null || hasWarden) && (
          <SecondaryButton onClick={() => setSheet('flag')}>
            {r.flag ? 'Flag again' : 'Flag'}
          </SecondaryButton>
        )}
        {r.flag && (
          <SecondaryButton
            disabled={busy}
            onClick={() => act(() => actions.unflag(on), 'Flag removed')}
          >
            Remove flag
          </SecondaryButton>
        )}
        {r.rest > 0 && !r.asked && (
          <SecondaryButton onClick={() => setSheet('again')}>
            {r.screenshots > 0 ? 'Ask for another screenshot' : 'Ask to send again'}
          </SecondaryButton>
        )}
      </div>
      <Sheet
        open={sheet === 'flag'}
        onClose={() => setSheet(null)}
        title={r.flag ? 'Flag again' : 'Flag this payment'}
      >
        <FlagForm
          to={hasWarden ? warden : null}
          first={r.disputed ? 'cash_wrong' : null}
          send={(reason, note) => actions.flag(on, reason, note)}
          onDone={() => setSheet(null)}
        />
      </Sheet>
      <Sheet
        open={sheet === 'again'}
        onClose={() => setSheet(null)}
        title={r.screenshots > 0 ? 'Ask for another screenshot' : 'Ask to send again'}
      >
        <AskForm
          resident={resident}
          screenshots={r.screenshots > 0}
          send={(reason) => actions.askAgain(on, reason)}
          onDone={() => setSheet(null)}
        />
      </Sheet>
    </div>
  );
}

function FlagForm({
  to,
  first,
  send,
  onDone,
}: {
  to: string | null;
  first: FlagReason | null;
  send: (reason: string, note: string) => Done;
  onDone: () => void;
}) {
  const [reason, setReason] = useState<FlagReason | null>(first);
  const [note, setNote] = useState('');
  const { busy, error, setError, act } = useAct();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason) return setError('Pick a reason');
        act(() => send(reason, note), to ? `Sent to ${to}` : 'Flagged', onDone);
      }}
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-base font-semibold">What is wrong?</legend>
        {FLAG_REASONS.map((r) => (
          <label
            key={r}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface p-3 text-base has-[:checked]:border-ink has-[:checked]:bg-primary-tint"
          >
            <input
              type="radio"
              name="reason"
              value={r}
              checked={reason === r}
              onChange={() => setReason(r)}
              className="h-5 w-5 accent-primary"
            />
            {FLAG[r]}
          </label>
        ))}
      </fieldset>
      <TextField
        name="note"
        label={reason === 'other' ? 'Note' : 'Note (optional)'}
        hint={to ? `Only ${to} sees this note` : 'Only you see this note'}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <FormError message={error} />
      <PrimaryButton type="submit" disabled={busy}>
        {busy ? 'Saving…' : to ? `Send to ${to}` : 'Flag'}
      </PrimaryButton>
    </form>
  );
}

function AskForm({
  resident,
  screenshots,
  send,
  onDone,
}: {
  resident: string;
  screenshots: boolean;
  send: (reason: string) => Done;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const { busy, error, act } = useAct();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        act(() => send(reason), `${resident} is asked to send it`, onDone);
      }}
    >
      <TextField
        name="why"
        label="Why?"
        hint={`${resident} reads this`}
        placeholder={
          screenshots
            ? 'Please pay the missing ₹500 and send that screenshot'
            : 'I don’t have this cash'
        }
        maxLength={200}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <p className="text-base text-ink-muted">What they sent and any recorded cash are kept.</p>
      <FormError message={error} />
      <PrimaryButton type="submit" disabled={busy}>
        {busy ? 'Sending…' : `Ask ${resident}`}
      </PrimaryButton>
    </form>
  );
}
