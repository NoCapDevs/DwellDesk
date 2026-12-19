'use client';

import { useActionState, useState } from 'react';
import { formatDate, normalizeIndianPhone, whatsappLink, type LocalDate } from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';

type State = ActionResult<{ token: string }> | null;
export type InviteAction = (prev: State, form: FormData) => Promise<State>;

/** Send joining link (1.7). Owners may set rent and deposit; wardens never see money. */
export function JoiningLinkPanel({
  bedId,
  bedName,
  pgName,
  today,
  earliest,
  canSetMoney,
  action,
}: {
  bedId: string;
  bedName: string;
  pgName: string;
  today: LocalDate;
  /** First day the bed is free (after someone leaves), if later than today. */
  earliest?: LocalDate | null;
  canSetMoney: boolean;
  action: InviteAction;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);
  const [phone, setPhone] = useState('');
  const [copied, setCopied] = useState(false);
  const e = state && !state.ok ? state.fieldErrors : undefined;

  if (state?.ok) {
    const link = `${window.location.origin}/j/${state.data.token}`;
    const text = `Hi! Here is your joining link for ${pgName}, ${bedName}. Fill it in on your phone (it takes 3 minutes): ${link}\nIt works for 7 days.`;
    let wa: string | null = null;
    try {
      wa = whatsappLink(phone ? normalizeIndianPhone(phone) : '', text);
    } catch {
      wa = whatsappLink('', text);
    }
    return (
      <div className="space-y-4">
        <Card className="space-y-2">
          <p className="text-lg font-bold">Joining link ready</p>
          <p className="break-all text-sm text-ink-muted">{link}</p>
          <p className="text-sm text-ink-muted">
            Works once, for 7 days. Making a new link stops this one.
          </p>
        </Card>
        <TextField
          name="phone"
          label="Their mobile (optional)"
          type="tel"
          inputMode="numeric"
          leading="+91"
          placeholder="98765 43210"
          value={phone}
          onChange={(ev) => setPhone(ev.target.value)}
        />
        <a
          href={wa}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-12 items-center justify-center rounded-xl bg-[#1f8f4e] text-lg font-bold text-white"
        >
          Send on WhatsApp
        </a>
        <SecondaryButton
          className="w-full"
          onClick={() =>
            void navigator.clipboard?.writeText(link).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? 'Copied' : 'Copy link'}
        </SecondaryButton>
      </div>
    );
  }

  const start = earliest && earliest > today ? earliest : today;
  return (
    <ActionForm action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="bedId" value={bedId} />
      <p className="text-base text-ink-muted">
        The new resident fills in their details and ID on their phone.
        {canSetMoney ? ' You approve them after.' : ' The owner approves them after.'}
      </p>
      {earliest && earliest > today && (
        <p className="text-base">This bed is free from {formatDate(earliest, true)}.</p>
      )}
      <TextField
        name="joinDate"
        label="Joining date"
        type="date"
        defaultValue={start}
        error={e?.joinDate}
      />
      {canSetMoney && (
        <>
          <TextField
            name="rent"
            label="Monthly rent (optional)"
            inputMode="numeric"
            leading="₹"
            placeholder="0"
            error={e?.rent}
          />
          <TextField
            name="deposit"
            label="Deposit (optional)"
            inputMode="numeric"
            leading="₹"
            placeholder="0"
            error={e?.deposit}
          />
        </>
      )}
      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? 'Making link…' : 'Make joining link'}
      </PrimaryButton>
    </ActionForm>
  );
}
