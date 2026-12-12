'use client';

import { useState, useTransition } from 'react';
import { PrimaryButton, SecondaryButton } from '@dwelldesk/ui';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';

export interface Reminder {
  tenancyId: string;
  name: string;
  link: string;
  whatsapp: string;
}
export type PrepareReminders = (tenancyIds: string[]) => Promise<ActionResult<Reminder[]>>;

/** One "Send on WhatsApp" button per tenant: Phase 1 opens WhatsApp, the owner taps send. */
export function ReminderList({ reminders }: { reminders: Reminder[] }) {
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  return (
    <ul className="space-y-2">
      {reminders.map((r) => (
        <li key={r.tenancyId} className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-base font-semibold">{r.name}</span>
          <a
            href={r.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSent((s) => new Set(s).add(r.tenancyId))}
            className="flex min-h-tap shrink-0 items-center rounded-xl bg-brand-700 px-4 text-base font-bold text-white aria-[current=true]:bg-brand-100 aria-[current=true]:text-brand-900"
            aria-current={sent.has(r.tenancyId)}
          >
            {sent.has(r.tenancyId) ? 'Opened ✓' : 'Send on WhatsApp'}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Button that prepares reminders, then shows the list. */
export function RemindButton({
  tenancyIds,
  prepare,
  label,
  primary = false,
}: {
  tenancyIds: string[];
  prepare: PrepareReminders;
  label: string;
  primary?: boolean;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult<Reminder[]> | null>(null);
  if (result?.ok) return <ReminderList reminders={result.data} />;
  const Button = primary ? PrimaryButton : SecondaryButton;
  return (
    <div className="space-y-2">
      <Button
        className="w-full"
        disabled={pending || tenancyIds.length === 0}
        onClick={() => start(async () => setResult(await prepare(tenancyIds)))}
      >
        {pending ? 'Getting links…' : label}
      </Button>
      <FormError message={result && !result.ok ? result.error.message : null} />
    </div>
  );
}

/** Copy the tenant's link, or replace it with a new one (the old one stops working). */
export function TenantLinkTools({
  tenancyId,
  prepare,
  renew,
}: {
  tenancyId: string;
  prepare: PrepareReminders;
  renew: (tenancyId: string) => Promise<ActionResult<Reminder[]>>;
}) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const copy = (r: ActionResult<Reminder[]>, done: string) => {
    if (!r.ok) return setMessage(r.error.message);
    const link = r.data[0]?.link ?? '';
    void navigator.clipboard?.writeText(link).then(
      () => setMessage(done),
      () => setMessage(link),
    );
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <SecondaryButton
          disabled={pending}
          onClick={() => start(async () => copy(await prepare([tenancyId]), 'Link copied'))}
        >
          Copy tenant link
        </SecondaryButton>
        <SecondaryButton
          disabled={pending}
          onClick={() => {
            if (window.confirm('Make a new link? The old one will stop working.')) {
              start(async () => copy(await renew(tenancyId), 'New link copied'));
            }
          }}
        >
          New link
        </SecondaryButton>
      </div>
      {message && (
        <p role="status" className="break-all text-sm text-ink-muted">
          {message}
        </p>
      )}
    </div>
  );
}
