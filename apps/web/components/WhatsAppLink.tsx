'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { Card, PrimaryButton, SecondaryButton, StatusPill } from '@dwelldesk/ui';
import type { ActionResult } from '@/lib/action';
import { Toggle } from '@/components/Toggle';
import { QrSvg } from '@/components/QrSvg';
import type { LinkCode, WaLinks } from '@/lib/wa/links';
import { watchLink } from '@/lib/wa/watch-link';

const time = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/** Connect WhatsApp (roadmap 1.23): link this person's number with a 10-minute code. */
export function WhatsAppLink({
  view,
  pgId,
  pgName,
  business,
  start,
  unlink,
  choose,
  alerts,
}: {
  view: WaLinks;
  pgId: string;
  pgName: string;
  business: string | null;
  start: () => Promise<ActionResult<LinkCode>>;
  unlink: () => Promise<ActionResult>;
  choose: (userId: string | null) => Promise<ActionResult>;
  alerts: (on: boolean) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [code, setCode] = useState<(LinkCode & { until: number }) | null>(null);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  const [wardenError, setWardenError] = useState('');
  const [pending, startTransition] = useTransition();

  // The page changes to Connected by itself.
  const linked = view.mine !== null;
  useEffect(() => {
    if (!code || linked) return;
    return watchLink({
      expiresAt: code.until,
      check: async () => {
        const res = await fetch(`/api/wa/link?pg=${pgId}`, { cache: 'no-store' });
        return res.ok && ((await res.json()) as { connected: boolean }).connected;
      },
      onConnected: () => router.refresh(),
      onExpired: () => {
        setCode(null);
        setExpired(true);
      },
    });
  }, [code, linked, pgId, router]);

  // Still shown when paused, so they can stop messages or unlink.
  if (!view.enabled && !view.mine) {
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
      if (r.ok) {
        setCode({ ...r.data, until: Date.now() + r.data.msLeft });
        setExpired(false);
      } else {
        setError(r.error.message);
        router.refresh(); // it may have connected meanwhile
      }
    });
  const remove = () =>
    startTransition(async () => {
      setError('');
      const r = await unlink();
      if (r.ok) setCode(null);
      else setError(r.error.message);
    });
  const turn = (on: boolean) =>
    startTransition(async () => {
      setError('');
      const r = await alerts(on);
      if (!r.ok) setError(r.error.message);
    });
  const pick = (userId: string | null) =>
    startTransition(async () => {
      setWardenError('');
      const r = await choose(userId);
      if (!r.ok) setWardenError(r.error.message);
    });

  const message = code ? `LINK ${code.code}` : '';
  const waUrl = business ? `https://wa.me/${business}?text=${encodeURIComponent(message)}` : null;

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Your WhatsApp">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-lg font-bold">Your WhatsApp</p>
            <span role="status">
              {mine ? (
                <StatusPill tone="good">Connected</StatusPill>
              ) : (
                <StatusPill tone="neutral">Not connected</StatusPill>
              )}
            </span>
          </div>
          {mine ? (
            <>
              <p className="text-base">
                Number ending {mine.number_end}.
                {!view.enabled && ` WhatsApp is paused for ${pgName}.`}
              </p>
              <Toggle
                label="Message me when something needs me"
                hint={
                  view.messages
                    ? 'On WhatsApp, or by email if that fails. For all your PGs, 9 am to 8 pm.'
                    : `Not sent for ${pgName} yet. This is for when they start.`
                }
                on={mine.alerts_on}
                disabled={pending}
                onChange={turn}
              />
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
              {waUrl ? (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-12 items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white"
                >
                  Open WhatsApp
                </a>
              ) : (
                <p className="text-sm text-ink-muted">Send it to the DwellDesk WhatsApp number.</p>
              )}
              {waUrl && (
                <div className="hidden items-center gap-4 md:flex">
                  <div className="h-40 w-40 shrink-0 rounded-lg border border-line bg-white">
                    <QrSvg text={waUrl} label="QR code that opens WhatsApp with your code" />
                  </div>
                  <p className="text-base">
                    Or scan this with your phone’s camera. WhatsApp opens with the message typed;
                    just send it.
                  </p>
                </div>
              )}
              <p className="text-sm text-ink-muted">
                This page changes to Connected by itself, a few seconds after you send it. Didn’t
                work?
              </p>
              <SecondaryButton type="button" disabled={pending} onClick={newCode}>
                Make a new code
              </SecondaryButton>
            </>
          ) : (
            <>
              {expired && (
                <p role="alert" className="text-base font-semibold">
                  That code has expired. Make a new one.
                </p>
              )}
              <p className="text-base">
                Get a WhatsApp message when something at {pgName} needs you, between 9 am and 8 pm.
                By connecting, you agree to get these alerts; send STOP any time to turn them off.
              </p>
              <PrimaryButton type="button" disabled={pending} onClick={newCode}>
                {pending ? 'Making a code…' : expired ? 'Make a new code' : 'Connect WhatsApp'}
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
