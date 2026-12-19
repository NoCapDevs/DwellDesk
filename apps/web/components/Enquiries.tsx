'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useState } from 'react';
import { encodeQr, formatDate, localDate, qrSvgPath, type LocalDate } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton, StatusPill, useToast } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import {
  STATUS_LABEL,
  VISIT_TIMES,
  sharing,
  showPhone,
  type Enquiry,
  type EnquiryStatus,
} from '@/lib/enquiries';

type State = ActionResult<string | undefined> | null;
type Action = (prev: State, form: FormData) => Promise<State>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const visitLabel = (v: string) => VISIT_TIMES.find(([k]) => k === v)?.[1] ?? v;

const SECTIONS: { status: EnquiryStatus; title: string }[] = [
  { status: 'new', title: 'New' },
  { status: 'visit_fixed', title: 'Visit fixed' },
  { status: 'visited', title: 'Visited' },
  { status: 'link_sent', title: 'Link sent' },
  { status: 'moved_in', title: 'Moved in' },
];

/** Enquiries (roadmap 1.9): New → Visit fixed → Visited → Link sent → Moved in. */
export function Enquiries({
  enquiries,
  today,
  bedsHref,
  action,
}: {
  enquiries: Enquiry[];
  today: LocalDate;
  /** Rooms page; `?enquiry=<id>` prefills the joining link. */
  bedsHref: string;
  action: Action;
}) {
  const closed = enquiries.filter((e) => e.status === 'closed');
  return (
    <div className="space-y-5">
      {enquiries.length === 0 && (
        <Card>
          <p className="text-base">
            No enquiries yet. Put the desk QR where visitors see it, or share the link.
          </p>
        </Card>
      )}
      {SECTIONS.map(({ status, title }) => {
        const list = enquiries.filter((e) => e.status === status);
        if (list.length === 0) return null;
        return (
          <section key={status} aria-labelledby={`enq-${status}`} className="space-y-2">
            <h2 id={`enq-${status}`} className="text-lg font-bold">
              {title} <span className="text-ink-muted">· {list.length}</span>
            </h2>
            {list.map((e) => (
              <EnquiryCard key={e.id} e={e} today={today} bedsHref={bedsHref} action={action} />
            ))}
          </section>
        );
      })}
      {closed.length > 0 && (
        <details className="rounded-card border border-line bg-surface p-4">
          <summary className="min-h-tap cursor-pointer text-base font-semibold">
            Closed · {closed.length}
          </summary>
          <div className="mt-3 space-y-2">
            {closed.map((e) => (
              <EnquiryCard key={e.id} e={e} today={today} bedsHref={bedsHref} action={action} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function EnquiryCard({
  e,
  today,
  bedsHref,
  action,
}: {
  e: Enquiry;
  today: LocalDate;
  bedsHref: string;
  action: Action;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const [fixing, setFixing] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) {
      setFixing(false);
      toast(state.data ?? 'Saved');
    }
  }, [state, toast]);

  const wa = `https://wa.me/${e.phone.replace('+', '')}`;
  const button = (status: EnquiryStatus, label: string, tone: 'primary' | 'plain' = 'plain') => (
    <ActionForm action={formAction}>
      <input type="hidden" name="id" value={e.id} />
      <input type="hidden" name="status" value={status} />
      {tone === 'primary' ? (
        <PrimaryButton type="submit" disabled={pending}>
          {label}
        </PrimaryButton>
      ) : (
        <SecondaryButton type="submit" disabled={pending}>
          {label}
        </SecondaryButton>
      )}
    </ActionForm>
  );

  return (
    <div role="group" aria-label={`Enquiry from ${e.name}`}>
      <Card className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-base font-bold">{e.name}</p>
            <p className="text-base text-ink-muted">
              {e.beds ? sharing(e.beds) : 'Any room'} · {monthLabel(e.moveInMonth)} ·{' '}
              {visitLabel(e.visitTime)}
            </p>
            {e.status === 'visit_fixed' && e.visitOn && (
              <p className="text-base font-semibold">Visit on {formatDate(localDate(e.visitOn))}</p>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <StatusPill tone={e.status === 'new' ? 'warn' : 'neutral'}>
              {STATUS_LABEL[e.status]}
            </StatusPill>
            {e.optIn && <span className="text-sm font-semibold text-ok">Bed alerts ✓</span>}
          </div>
        </div>
        <div className="flex gap-4">
          <a
            href={`tel:${e.phone}`}
            className="min-h-tap content-center font-semibold text-primary"
          >
            Call {showPhone(e.phone)}
          </a>
          <a
            href={wa}
            target="_blank"
            rel="noreferrer"
            className="min-h-tap content-center font-semibold text-primary"
          >
            WhatsApp
          </a>
        </div>

        {e.status === 'new' && !fixing && (
          <div className="grid grid-cols-2 gap-2">
            <PrimaryButton type="button" onClick={() => setFixing(true)}>
              Fix a visit
            </PrimaryButton>
            {button('closed', 'Close')}
          </div>
        )}
        {fixing && (
          <ActionForm action={formAction} className="space-y-2">
            <input type="hidden" name="id" value={e.id} />
            <input type="hidden" name="status" value="visit_fixed" />
            <label className="block text-base font-semibold" htmlFor={`visit-${e.id}`}>
              Visit date
            </label>
            <input
              id={`visit-${e.id}`}
              type="date"
              name="visitOn"
              min={today}
              defaultValue={today}
              className="min-h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-base"
            />
            <div className="grid grid-cols-2 gap-2">
              <PrimaryButton type="submit" disabled={pending}>
                Save visit
              </PrimaryButton>
              <SecondaryButton type="button" onClick={() => setFixing(false)}>
                Back
              </SecondaryButton>
            </div>
          </ActionForm>
        )}
        {e.status === 'visit_fixed' && (
          <div className="grid grid-cols-2 gap-2">
            {button('visited', 'Visited', 'primary')}
            {button('closed', 'Close')}
          </div>
        )}
        {e.status === 'visited' && (
          <div className="space-y-2">
            <Link
              href={`${bedsHref}?enquiry=${e.id}`}
              className="flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover"
            >
              Send a joining link
            </Link>
            {button('closed', 'Close')}
          </div>
        )}
        {e.status === 'link_sent' && (
          <Link
            href={`${bedsHref}?enquiry=${e.id}`}
            className="inline-flex min-h-tap items-center font-semibold text-primary"
          >
            Make a new link →
          </Link>
        )}
        {e.status === 'closed' && button('new', 'Reopen')}
        <FormError message={state && !state.ok ? state.error.message : null} />
      </Card>
    </div>
  );
}

/** The desk QR: shown on screen, printed as a poster for the front desk. */
export function DeskQr({ token, pgName }: { token: string; pgName: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => setUrl(`${window.location.origin}/e/${token}`), [token]);
  const code = useMemo(() => (url ? encodeQr(url) : null), [url]);
  const toast = useToast();
  const share = `Rooms and rent at ${pgName}. See free beds and ask for a visit: ${url}`;

  const qr = code && (
    <svg
      viewBox={`0 0 ${code.size + 8} ${code.size + 8}`}
      role="img"
      aria-label={`QR code for ${url}`}
      shapeRendering="crispEdges"
      className="h-full w-full"
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={qrSvgPath(code)} fill="#16181D" />
    </svg>
  );

  return (
    <>
      <Card className="space-y-3 print:hidden">
        <div className="flex items-start gap-4">
          <div
            className="h-28 w-28 shrink-0 rounded-lg border border-line bg-white"
            data-testid="desk-qr"
          >
            {qr}
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-base font-bold">Desk QR</p>
            <p className="text-base text-ink-muted">
              Visitors scan it to see free beds and leave their number.
            </p>
            <p className="text-sm break-all text-ink-muted" data-testid="enquiry-link">
              {url}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <SecondaryButton
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(url);
              toast('Link copied');
            }}
          >
            Copy
          </SecondaryButton>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(share)}`}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-12 items-center justify-center rounded-md border border-line-strong bg-surface px-3 text-base font-semibold"
          >
            WhatsApp
          </a>
          <SecondaryButton type="button" onClick={() => window.print()}>
            Print
          </SecondaryButton>
        </div>
      </Card>
      <div className="hidden min-h-[90vh] flex-col items-center justify-center gap-6 p-10 text-center print:flex">
        <p className="text-2xl font-bold">dwelldesk</p>
        <h1 className="text-5xl font-bold">{pgName}</h1>
        <p className="text-3xl">Looking for a room? Scan to see free beds and rent.</p>
        <div className="h-[22rem] w-[22rem]">{qr}</div>
        <p className="text-xl break-all">{url}</p>
      </div>
    </>
  );
}
