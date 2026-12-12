'use client';

import { useState } from 'react';
import type { LocalDate } from '@dwelldesk/core';
import type { ActionResult } from '@/lib/action';
import { PaymentForm } from './RentScreen';

type State = ActionResult<string | undefined> | null;

/** Remounts the form after each save so the next entry starts empty. */
export function WardenCashForm({
  tenants,
  today,
  action,
}: {
  tenants: { tenancyId: string; label: string }[];
  today: LocalDate;
  action: (prev: State, form: FormData) => Promise<State>;
}) {
  const [round, setRound] = useState(0);
  return (
    <PaymentForm
      key={round}
      tenants={tenants}
      today={today}
      action={action}
      onDone={() => setRound((n) => n + 1)}
      submitLabel="Send to owner"
    />
  );
}
