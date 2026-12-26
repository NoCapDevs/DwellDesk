'use client';

import { useState, useTransition } from 'react';
import { Card } from '@dwelldesk/ui';
import { Toggle } from '@/components/Toggle';
import { FormError } from '@/components/fields';
import type { ActionResult } from '@/lib/action';
import { WHATSAPP_BOX } from '@/lib/privacy-notice';
import type { TenantWhatsApp as View } from '@/lib/tenant-whatsapp';

/** The resident's own choice: WhatsApp messages on or off. */
export function TenantWhatsApp({
  token,
  pgName,
  view,
  save,
}: {
  token: string;
  pgName: string;
  view: View;
  save: (token: string, on: boolean) => Promise<ActionResult>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section aria-labelledby="wa-h" className="space-y-2">
      <h2 id="wa-h" className="text-lg font-bold text-ink">
        WhatsApp
      </h2>
      <Card className="space-y-2">
        <Toggle
          label={WHATSAPP_BOX}
          hint={
            view.sending
              ? `To your number ending ${view.number_end}. WhatsApp (Meta) carries them.`
              : `${pgName} doesn’t send these yet. We’ll start when it does.`
          }
          on={view.on}
          disabled={pending}
          onChange={(on) =>
            start(async () => {
              const r = await save(token, on);
              setError(r.ok ? null : r.error.message);
            })
          }
        />
        <FormError message={error} />
      </Card>
    </section>
  );
}
