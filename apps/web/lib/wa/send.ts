/**
 * Sends free-form WhatsApp replies (no templates: they are paid, and the pilot never sends one).
 * `graph` calls the Cloud API; `log` prints instead, for local runs and tests, and is refused in
 * production.
 */
export interface WaSender {
  readonly name: 'graph' | 'log';
  send(to: string, text: string, signal?: AbortSignal): Promise<{ ok: boolean; id: string | null }>;
}

export class WaConfigError extends Error {}

export type WaEnv = {
  WA_SEND_MODE?: string | undefined;
  WA_PHONE_NUMBER_ID?: string | undefined;
  WA_ACCESS_TOKEN?: string | undefined;
  WA_GRAPH_VERSION?: string | undefined;
  VERCEL_ENV?: string | undefined;
};

const logSender: WaSender = {
  name: 'log',
  send(_to, text) {
    // Never the number. Local and preview only.
    console.info(`[wa] reply (log mode): ${text}`);
    return Promise.resolve({ ok: true, id: null });
  },
};

function graphSender(phoneNumberId: string, token: string, version: string): WaSender {
  return {
    name: 'graph',
    async send(to, text, signal) {
      const res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'text',
          text: { preview_url: false, body: text.slice(0, 4096) },
        }),
        ...(signal ? { signal } : {}),
      });
      const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[] };
      return res.ok ? { ok: true, id: json.messages?.[0]?.id ?? null } : { ok: false, id: null };
    },
  };
}

export function selectWaSender(env: WaEnv): WaSender {
  switch (env.WA_SEND_MODE) {
    case 'log':
      if (env.VERCEL_ENV === 'production') {
        throw new WaConfigError('The log WhatsApp sender is not allowed in production');
      }
      return logSender;
    case 'graph':
      if (!env.WA_PHONE_NUMBER_ID || !env.WA_ACCESS_TOKEN) {
        throw new WaConfigError('WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN are needed for WhatsApp');
      }
      return graphSender(
        env.WA_PHONE_NUMBER_ID,
        env.WA_ACCESS_TOKEN,
        env.WA_GRAPH_VERSION || 'v25.0',
      );
    case undefined:
    case '':
      throw new WaConfigError('WA_SEND_MODE is not set');
    default:
      throw new WaConfigError(`Unknown WA_SEND_MODE "${env.WA_SEND_MODE}"`);
  }
}
