import { after } from 'next/server';
import { createAnonClient } from '@/lib/supabase/anon';
import type { WaDb } from './db';
import { dispatchAlerts } from './dispatch';
import { emailSenderFromEnv } from './email';
import { waSenderFromEnv } from './send';

/**
 * Call after a change that can raise a staff alert. Sends once the response has gone out, so it
 * never slows the page or fails the action. Does nothing where WhatsApp isn't set up.
 */
export function sendAlertsSoon(): void {
  const key = process.env.WA_WEBHOOK_KEY;
  if (!key || !process.env.WA_SEND_MODE) return;
  after(async () => {
    try {
      await dispatchAlerts({
        db: createAnonClient() as unknown as WaDb,
        sender: waSenderFromEnv(),
        key,
        // Only told that there is one: the scheduler, a minute later, sends the emails.
        email: emailSenderFromEnv(),
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          msg: 'wa.dispatch_failed',
          reason: error instanceof Error ? error.name : '',
        }),
      );
    }
  });
}
