'use client';

import { useEffect, useRef, useState } from 'react';
import { PrimaryButton, SecondaryButton } from '@dwelldesk/ui';
import { FormError } from '@/components/fields';
import { Segments } from '@/components/RentBits';
import type { ActionResult } from '@/lib/action';
import { shrinkPhoto } from '@/lib/shrink-photo';
import { useAct } from '@/lib/use-act';

export interface SendActions {
  upload: (form: FormData) => Promise<ActionResult<string>>;
  send: (token: string, proofIds: string[]) => Promise<ActionResult<string>>;
  paidCash: (token: string, invoiceId: string) => Promise<ActionResult<string>>;
  cashIsWrong: (token: string, invoiceId: string) => Promise<ActionResult<string>>;
}
interface To {
  token: string;
  invoiceId: string;
  actions: SendActions;
}
const SENT = 'Sent. The owner will check it.';
const MOST = 3;

/** First sending: paid online with a screenshot, or paid with cash. No amount is ever asked. */
export function SendPayment({ to, who }: { to: To; who: 'warden' | 'owner' }) {
  const [how, setHow] = useState<'online' | 'cash'>('online');
  const { busy, error, setError, act } = useAct();
  return (
    <div className="space-y-4">
      <Segments
        legend="How did you pay?"
        name={`how-${to.invoiceId}`}
        options={[
          ['online', 'Paid online'],
          ['cash', 'Paid with cash'],
        ]}
        value={how}
        onChange={(v) => {
          setHow(v);
          setError(null);
        }}
      />
      {how === 'online' ? (
        <AttachScreenshot to={to} />
      ) : (
        <>
          <p className="text-base text-ink-muted">
            {who === 'warden'
              ? 'Your warden records how much cash you gave.'
              : 'The owner checks how much cash you gave.'}{' '}
            If it was part of the bill, you will be asked to pay the rest.
          </p>
          <FormError message={error} />
          <PrimaryButton
            disabled={busy}
            onClick={() => act(() => to.actions.paidCash(to.token, to.invoiceId), SENT)}
          >
            {busy ? 'Sending…' : 'Send for approval'}
          </PrimaryButton>
        </>
      )}
    </div>
  );
}

/** Up to three screenshots, sent together. */
export function AttachScreenshot({ to }: { to: To }) {
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, setError, act } = useAct();
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const add = (list: FileList | null) => {
    const picked = [...(list ?? [])].slice(0, MOST - files.length).map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { file, url };
    });
    if (picked.length > 0) setError(null);
    setFiles((f) => [...f, ...picked]);
    if (input.current) input.current.value = '';
  };

  const send = () => {
    if (files.length === 0) return setError('Attach the screenshot of your payment.');
    act(async () => {
      const ids: string[] = [];
      for (const { file } of files) {
        const form = new FormData();
        form.set('token', to.token);
        form.set('invoiceId', to.invoiceId);
        form.set('proof', await shrinkPhoto(file), 'proof.jpg');
        const r = await to.actions.upload(form);
        if (!r.ok) return r;
        ids.push(r.data);
      }
      return to.actions.send(to.token, ids);
    }, SENT);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-base font-semibold">Payment screenshot</p>
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-3">
            {files.map((f, i) => (
              <li key={f.url} className="w-24">
                {/* eslint-disable-next-line @next/next/no-img-element -- a picture still on the phone */}
                <img
                  src={f.url}
                  alt={`Screenshot ${i + 1}`}
                  className="h-32 w-24 rounded-xl border border-line object-cover object-top"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setFiles((all) => all.filter((x) => x.url !== f.url))}
                  className="min-h-tap w-full text-base font-semibold text-ink-muted"
                  aria-label={`Remove screenshot ${i + 1}`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length < MOST && (
          <label className="flex min-h-12 cursor-pointer items-center justify-center rounded-md border border-line-strong bg-surface px-4 text-base font-semibold has-focus-visible:outline-3 has-focus-visible:outline-primary-hi">
            {files.length === 0 ? 'Choose screenshot' : 'Add another'}
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png"
              multiple
              disabled={busy}
              onChange={(e) => add(e.target.files)}
              className="sr-only"
            />
          </label>
        )}
      </div>
      <FormError message={error} />
      <PrimaryButton disabled={busy} onClick={send}>
        {busy ? 'Sending…' : 'Send for approval'}
      </PrimaryButton>
    </div>
  );
}

/** The warden recorded all of it in cash: is that right? */
export function ConfirmCash({ to }: { to: To }) {
  const { busy, error, act } = useAct();
  return (
    <div className="space-y-2">
      <FormError message={error} />
      <PrimaryButton
        disabled={busy}
        onClick={() => act(() => to.actions.paidCash(to.token, to.invoiceId), SENT)}
      >
        {busy ? 'Sending…' : 'Yes, send for approval'}
      </PrimaryButton>
    </div>
  );
}

export function CashIsWrong({ to }: { to: To }) {
  const { busy, error, act } = useAct();
  const [sure, setSure] = useState(false);
  const wrong = () =>
    act(() => to.actions.cashIsWrong(to.token, to.invoiceId), 'The owner will check the cash.');
  return (
    <div className="space-y-2">
      <FormError message={error} />
      {sure ? (
        <div className="space-y-2 rounded-xl border border-line p-3">
          <p className="text-base">Tell the owner that this cash amount is wrong?</p>
          <div className="grid grid-cols-2 gap-2">
            <SecondaryButton onClick={() => setSure(false)}>Back</SecondaryButton>
            <PrimaryButton disabled={busy} onClick={wrong}>
              Yes, it is wrong
            </PrimaryButton>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setSure(true)}
          className="min-h-tap w-full text-base font-semibold text-ink-muted underline"
        >
          This cash amount is wrong
        </button>
      )}
    </div>
  );
}
