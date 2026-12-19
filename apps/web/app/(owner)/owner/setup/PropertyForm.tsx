'use client';

import { useActionState, useEffect, useState } from 'react';
import { ActionBar, Card, PrimaryButton, useToast } from '@dwelldesk/ui';
import { ChoiceGroup, FormError, TextField } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { ActionForm } from '@/components/ActionForm';
import { saveProperty } from './actions';

export interface PropertyFormValues {
  propertyId: string | null;
  name: string;
  area: string;
  city: string;
  address: string;
  upiId: string;
  payeeName: string;
  billingMode: 'calendar' | 'anniversary' | null;
  dueDay: number;
  depositMonths: number;
  noticeDays: number;
  lockInMonths: number;
  houseRules: string;
  idRetentionDays: number;
  lateFeeKind: 'none' | 'flat' | 'per_day';
  lateFeeRupees: number;
  lateFeeGraceDays: number;
  lateFeeCapRupees: number | null;
}

export function PropertyForm({ initial }: { initial: PropertyFormValues }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(
    saveProperty,
    null,
  );
  const [lateFeeKind, setLateFeeKind] = useState(initial.lateFeeKind);
  const toast = useToast();
  const e = state && !state.ok ? state.fieldErrors : undefined;

  useEffect(() => {
    if (state?.ok) toast('PG saved');
  }, [state, toast]);

  return (
    <ActionForm action={action} className="space-y-4" noValidate>
      {initial.propertyId && <input type="hidden" name="propertyId" value={initial.propertyId} />}

      <Card className="space-y-4">
        <h2 className="text-lg font-bold">PG</h2>
        <TextField
          name="name"
          label="PG name"
          defaultValue={initial.name}
          placeholder="Sunrise Koramangala"
          error={e?.name}
          required
        />
        <TextField
          name="area"
          label="Area"
          hint="Optional, like Wakad"
          defaultValue={initial.area}
          error={e?.area}
        />
        <TextField
          name="city"
          label="City"
          defaultValue={initial.city}
          placeholder="Bengaluru"
          autoComplete="address-level2"
          error={e?.city}
          required
        />
        <TextField
          name="address"
          label="Address"
          hint="Optional"
          defaultValue={initial.address}
          autoComplete="street-address"
          error={e?.address}
        />
      </Card>

      <Card className="space-y-4">
        <h2 className="text-lg font-bold">Rent collection</h2>
        <TextField
          name="upiId"
          label="Your UPI ID"
          hint="Residents pay rent straight to this UPI ID. DwellDesk never holds the money."
          placeholder="yourname@okhdfc"
          defaultValue={initial.upiId}
          autoCapitalize="none"
          spellCheck={false}
          error={e?.upiId}
        />
        <TextField
          name="payeeName"
          label="Name shown in the UPI app"
          hint="Optional"
          defaultValue={initial.payeeName}
          error={e?.payeeName}
        />
        <ChoiceGroup
          name="billingMode"
          legend="How do rent months work?"
          defaultValue={initial.billingMode}
          error={e?.billingMode}
          choices={[
            {
              value: 'calendar',
              label: 'Calendar month',
              hint: 'Everyone pays for 1st to end of month. First month is part-paid.',
            },
            {
              value: 'anniversary',
              label: 'From joining date',
              hint: 'Each resident’s month starts on the day they joined.',
            },
          ]}
        />
        <TextField
          name="dueDay"
          label="Rent due by (day of month)"
          hint="For calendar months. In short months we use the last day."
          type="number"
          inputMode="numeric"
          min={1}
          max={31}
          defaultValue={initial.dueDay}
          error={e?.dueDay}
        />
        <TextField
          name="depositMonths"
          label="Deposit (months of rent)"
          hint="0 to 3. Joining links start with this."
          type="number"
          inputMode="numeric"
          min={0}
          max={3}
          defaultValue={initial.depositMonths}
          error={e?.depositMonths}
        />
      </Card>

      <Card className="space-y-4">
        <h2 className="text-lg font-bold">Rules</h2>
        <TextField
          name="noticeDays"
          label="Notice period (days)"
          type="number"
          inputMode="numeric"
          min={0}
          max={180}
          defaultValue={initial.noticeDays}
          error={e?.noticeDays}
        />
        <TextField
          name="lockInMonths"
          label="Lock-in (months)"
          hint="Minimum stay. 0 for none."
          type="number"
          inputMode="numeric"
          min={0}
          max={24}
          defaultValue={initial.lockInMonths}
          error={e?.lockInMonths}
        />
        <label className="block">
          <span className="mb-1 block text-base font-semibold">House rules</span>
          <span className="mb-1 block text-sm text-ink-muted">
            New residents agree to these on their joining link. One rule per line.
          </span>
          <textarea
            name="houseRules"
            rows={5}
            maxLength={3000}
            defaultValue={initial.houseRules}
            placeholder={'No guests after 10 pm\nGate closes at 11 pm'}
            className="w-full rounded-xl border border-line bg-surface p-3 text-lg"
          />
          {e?.houseRules && (
            <span className="mt-1 block text-base text-danger">{e.houseRules}</span>
          )}
        </label>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-lg font-bold">ID photos</h2>
        <TextField
          name="idRetentionDays"
          label="Delete ID photos this many days after a resident leaves"
          hint="Between 30 and 3650. Your residents were told 180 days or less."
          type="number"
          inputMode="numeric"
          min={30}
          max={3650}
          defaultValue={initial.idRetentionDays}
          error={e?.idRetentionDays}
        />
      </Card>

      <Card className="space-y-4">
        <h2 className="text-lg font-bold">Late fee</h2>
        <div
          onChange={(ev) => {
            const t = ev.target as HTMLInputElement;
            if (t.name === 'lateFeeKind')
              setLateFeeKind(t.value as PropertyFormValues['lateFeeKind']);
          }}
        >
          <ChoiceGroup
            name="lateFeeKind"
            legend="If rent is late"
            defaultValue={initial.lateFeeKind}
            error={e?.lateFeeKind}
            choices={[
              { value: 'none', label: 'No late fee' },
              { value: 'flat', label: 'One fixed amount' },
              { value: 'per_day', label: 'An amount for every late day' },
            ]}
          />
        </div>
        {lateFeeKind !== 'none' && (
          <>
            <TextField
              name="lateFeeRupees"
              label={lateFeeKind === 'flat' ? 'Late fee (₹)' : 'Late fee per day (₹)'}
              type="number"
              inputMode="numeric"
              min={1}
              leading="₹"
              defaultValue={initial.lateFeeRupees || ''}
              error={e?.lateFeeRupees}
            />
            <TextField
              name="lateFeeGraceDays"
              label="Days after the due date before it applies"
              type="number"
              inputMode="numeric"
              min={0}
              max={31}
              defaultValue={initial.lateFeeGraceDays}
              error={e?.lateFeeGraceDays}
            />
            {lateFeeKind === 'per_day' && (
              <TextField
                name="lateFeeCapRupees"
                label="Maximum late fee (₹)"
                hint="Optional"
                type="number"
                inputMode="numeric"
                min={1}
                leading="₹"
                defaultValue={initial.lateFeeCapRupees ?? ''}
                error={e?.lateFeeCapRupees}
              />
            )}
          </>
        )}
      </Card>

      <FormError message={state && !state.ok && !e ? state.error.message : null} />
      <ActionBar>
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? 'Saving…' : initial.propertyId ? 'Save changes' : 'Save and add rooms'}
        </PrimaryButton>
      </ActionBar>
    </ActionForm>
  );
}
