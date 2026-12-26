'use client';

import { useState, useTransition } from 'react';
import { Card, PrimaryButton, SecondaryButton, StatusPill } from '@dwelldesk/ui';
import type { ActionResult } from '@/lib/action';
import type { WaLinks } from '@/lib/wa/links';

const time = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/** Connect WhatsApp (roadmap 1.23): link this person's number with a 10-minute code. */
export function WhatsAppLink({
  view,
  pgName,
  business,
  start,
  unlink,
  choose,
}: {
  view: WaLinks;
  pgName: string;
  business: string | null;
  start: () => Promise<ActionResult<{ code: string; expiresAt: string }>>;
  unlink: () => Promise<ActionResult>;
  choose: (userId: string | null) => Promise<ActionResult>;
}) {
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState('');
  const [wardenError, setWardenError] = useState('');
  const [pending, startTransition] = useTransition();

  if (!view.enabled) {
    return (
      <Card>
        <p className="text-lg font-bold">Not on for {pgName} yet</p>
        <p className="mt-1 text-base text-ink-muted">
          DwellDesk on WhatsApp is in a small pilot. We’ll tell you when it opens for your PG.
        </p>
      </Card>
    );
  }

  const { mine } = view;

  const newCode = () =>
    startTransition(async () => {
      setError('');
      const r = await start();
      if (r.ok) setCode(r.data);
      else setError(r.error.message);
    });
  const remove = () =>
    startTransition(async () => {
      setError('');
      const r = await unlink();
      if (r.ok) setCode(null);
      else setError(r.error.message);
    });
  const pick = (userId: string | null) =>
    startTransition(async () => {
      setWardenError('');
      const r = await choose(userId);
      if (!r.ok) setWardenError(r.error.message);
    });

  const message = code ? `LINK ${code.code}` : '';

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Your WhatsApp">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-lg font-bold">Your WhatsApp</p>
            {mine ? (
              <StatusPill tone="good">Connected</StatusPill>
            ) : (
              <StatusPill tone="neutral">Not connected</StatusPill>
            )}
          </div>
          {mine ? (
            <>
              <p className="text-base">
                Number ending {mine.number_end}.{' '}
                {mine.alerts_on
                  ? 'You get a message when something needs you. Send STOP on WhatsApp to turn these off.'
                  : 'Alerts are off. Send START on WhatsApp to turn them back on.'}
              </p>
              {!view.allowed && (
                <p className="text-base">
                  The owner hasn’t chosen you for WhatsApp at {pgName}, so nothing about this PG is
                  sent to you.
                </p>
              )}
              <SecondaryButton type="button" disabled={pending} onClick={remove}>
                Unlink my number
              </SecondaryButton>
            </>
          ) : !view.allowed ? (
            <p className="text-base text-ink-muted">
              One warden per PG can use WhatsApp. Ask the owner to choose you on their WhatsApp
              page.
            </p>
          ) : code ? (
            <>
              <p className="text-base">
                Send this from your WhatsApp before {time(code.expiresAt)}:
              </p>
              <p
                className="num rounded-xl bg-surface-2 p-3 text-center text-2xl font-bold tracking-widest"
                data-testid="wa-code"
              >
                {message}
              </p>
              {business ? (
                <a
                  href={`https://wa.me/${business}?text=${encodeURIComponent(message)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-12 items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white"
                >
                  Open WhatsApp
                </a>
              ) : (
                <p className="text-sm text-ink-muted">Send it to the DwellDesk WhatsApp number.</p>
              )}
              <p className="text-sm text-ink-muted">Then reload this page. Didn’t work?</p>
              <SecondaryButton type="button" disabled={pending} onClick={newCode}>
                Make a new code
              </SecondaryButton>
            </>
          ) : (
            <>
              <p className="text-base">
                Get a WhatsApp message when something at {pgName} needs you. By connecting, you
                agree to get these alerts; send STOP any time to turn them off.
              </p>
              <PrimaryButton type="button" disabled={pending} onClick={newCode}>
                {pending ? 'Making a code…' : 'Connect WhatsApp'}
              </PrimaryButton>
            </>
          )}
          {error && (
            <p role="alert" className="text-base font-semibold text-danger">
              {error}
            </p>
          )}
        </Card>
      </div>

      {view.role === 'owner' && (
        <div role="group" aria-label="Warden on WhatsApp">
          <Card className="space-y-3">
            <div>
              <p className="text-lg font-bold">Warden on WhatsApp</p>
              <p className="text-base text-ink-muted">
                Choose one warden for {pgName}. They connect their own phone from their WhatsApp
                page. Choosing someone else stops it for the first one at once.
              </p>
            </div>
            {view.wardens.length === 0 && (
              <p className="text-base">This PG has no warden. Alerts come to you.</p>
            )}
            {view.wardens.map((w) => (
              <div
                key={w.user_id}
                role="group"
                aria-label={w.name}
                className="space-y-2 rounded-xl border border-line p-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate text-base font-semibold">{w.name}</p>
                  {w.chosen && (
                    <StatusPill tone={w.number_end ? 'good' : 'neutral'}>
                      {w.number_end ? 'Connected' : 'Chosen'}
                    </StatusPill>
                  )}
                </div>
                {w.chosen && (
                  <p className="text-base text-ink-muted">
                    {w.number_end
                      ? `Number ending ${w.number_end}.`
                      : 'Waiting for them to connect their phone.'}
                  </p>
                )}
                <SecondaryButton
                  type="button"
                  disabled={pending}
                  onClick={() => pick(w.chosen ? null : w.user_id)}
                >
                  {w.chosen ? 'Stop WhatsApp for this warden' : 'Choose this warden'}
                </SecondaryButton>
              </div>
            ))}
            {wardenError && (
              <p role="alert" className="text-base font-semibold text-danger">
                {wardenError}
              </p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
