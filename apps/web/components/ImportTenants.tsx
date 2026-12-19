'use client';

import { useActionState, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  formatDate,
  formatINR,
  IMPORT_COLUMNS,
  parseTenantSheet,
  type LocalDate,
} from '@dwelldesk/core';
import { Card, PrimaryButton, SecondaryButton } from '@dwelldesk/ui';
import { ActionForm } from '@/components/ActionForm';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';

type State = ActionResult<string | undefined> | null;

/** Paste → check → import (spec docs/specs/2026-12-13-import-tenants). */
export function ImportTenants({
  beds,
  today,
  action,
}: {
  /** "room|BED" → current bed status. */
  beds: Record<string, string>;
  today: LocalDate;
  action: (prev: State, form: FormData) => Promise<State>;
}) {
  const [text, setText] = useState('');
  const [checked, setChecked] = useState(false);
  const [state, formAction, pending] = useActionState<State, FormData>(action, null);

  const result = useMemo(() => {
    const parsed = parseTenantSheet(text, today);
    const bedErrors = parsed.rows.flatMap((r) => {
      const status = beds[`${r.room.toLowerCase()}|${r.bed}`];
      if (!status)
        return [{ line: r.line, message: `Row ${r.line}: room ${r.room} has no bed ${r.bed}` }];
      if (status !== 'vacant')
        return [
          { line: r.line, message: `Row ${r.line}: room ${r.room} bed ${r.bed} is not empty` },
        ];
      return [];
    });
    const errors = [...parsed.errors, ...bedErrors].sort((a, b) => a.line - b.line);
    const bad = new Set(bedErrors.map((e) => e.line));
    return { rows: parsed.rows.filter((r) => !bad.has(r.line)), errors };
  }, [text, today, beds]);

  if (state?.ok) {
    return (
      <Card className="space-y-3">
        <p className="text-xl font-bold">{state.data}</p>
        <p className="text-base">
          Their dues are on the Rent tab. Billing starts with the next rent month.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Link
            href="/owner/beds"
            className="flex min-h-12 items-center justify-center rounded-xl border border-line font-semibold"
          >
            See beds
          </Link>
          <Link
            href="/owner/rent"
            className="flex min-h-12 items-center justify-center rounded-xl bg-primary font-semibold text-white"
          >
            See rent
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <ActionForm action={formAction} className="space-y-4">
      <Card className="space-y-2">
        <p className="text-base font-semibold">Columns, in this order:</p>
        <p className="text-base">{IMPORT_COLUMNS.join(' · ')}</p>
        <p className="text-sm text-ink-muted">
          Copy the rows from Excel or Google Sheets and paste below. Dates like 15/03/2025. Deposit
          and dues can be empty. Dues today = everything they owe now, this month included if
          unpaid.
        </p>
      </Card>
      <label className="block">
        <span className="mb-1 block text-base font-semibold">Your resident list</span>
        <textarea
          name="sheet"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setChecked(false);
          }}
          rows={8}
          spellCheck={false}
          placeholder={'101\tA\tAsha Rao\t98765 43210\t15/03/2025\t9000\t10000\t4500'}
          className="w-full rounded-xl border border-line bg-surface p-3 font-mono text-base"
        />
      </label>

      {!checked ? (
        <SecondaryButton
          className="w-full"
          disabled={text.trim() === ''}
          onClick={() => setChecked(true)}
        >
          Check
        </SecondaryButton>
      ) : (
        <div className="space-y-3">
          {result.errors.length > 0 && (
            <Card className="space-y-1 border-danger">
              <p className="text-base font-bold text-danger">Fix these first</p>
              <ul className="list-disc pl-5 text-base">
                {result.errors.map((e, i) => (
                  <li key={i}>{e.message}</li>
                ))}
              </ul>
            </Card>
          )}
          {result.rows.length > 0 && (
            <Card className="p-3">
              <ul className="divide-y divide-line">
                {result.rows.map((r) => (
                  <li key={r.line} className="py-2">
                    <p className="text-base font-semibold">
                      {r.name} · Room {r.room} {r.bed}
                    </p>
                    <p className="text-sm text-ink-muted">
                      Joined {formatDate(r.joinDate, true)} · Rent {formatINR(r.rent)}
                      {r.deposit > 0 && ` · Deposit ${formatINR(r.deposit)}`}
                      {r.dues > 0 && ` · Owes ${formatINR(r.dues)}`}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <FormError message={state && !state.ok ? state.error.message : null} />
          <PrimaryButton
            type="submit"
            disabled={pending || result.errors.length > 0 || result.rows.length === 0}
          >
            {pending
              ? 'Importing…'
              : `Import ${result.rows.length} ${result.rows.length === 1 ? 'resident' : 'residents'}`}
          </PrimaryButton>
        </div>
      )}
    </ActionForm>
  );
}
