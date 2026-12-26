import type { Reply } from '@dwelldesk/assistant';
import type { AlertMessage } from './alerts';
import { renderTemplate, TEMPLATE_LANGUAGE, TEMPLATES } from './templates';

export interface SendResult {
  ok: boolean;
  /** Meta's message id, which delivery statuses refer to. */
  id: string | null;
  /** Meta's error code, or the HTTP status. */
  error?: string;
  /** True when trying again later could work. */
  retry?: boolean;
  /** True when it may have gone out: sending again could send it twice. */
  unsure?: boolean;
}

/**
 * Sends WhatsApp messages: free-form replies (inside the 24-hour window) and approved templates
 * (any time; Meta charges for each). `graph` calls the Cloud API; `log` prints instead, for local
 * runs and tests, and is refused in production.
 */
export interface WaSender {
  readonly name: 'graph' | 'log';
  /** `ref` is our own message id: Meta returns it with its delivery updates. */
  send(to: string, reply: Reply, ref: string, signal?: AbortSignal): Promise<SendResult>;
  sendTemplate(
    to: string,
    message: AlertMessage,
    ref: string,
    signal?: AbortSignal,
  ): Promise<SendResult>;
}

export class WaConfigError extends Error {}

export type WaEnv = {
  WA_SEND_MODE?: string | undefined;
  WA_PHONE_NUMBER_ID?: string | undefined;
  WA_ACCESS_TOKEN?: string | undefined;
  WA_GRAPH_VERSION?: string | undefined;
  /** A stand-in for Meta, for the load test. Refused in production. */
  WA_GRAPH_URL?: string | undefined;
  VERCEL_ENV?: string | undefined;
};

/** Never prints the number. Local and preview only. */
const logSender: WaSender = {
  name: 'log',
  send(_to, reply) {
    const tap = reply.buttons ?? reply.list?.rows ?? [];
    console.info(
      `[wa] reply (log mode): ${[reply.text, ...tap.map((b) => `[${b.title}]`)].join('\n')}`,
    );
    return Promise.resolve({ ok: true, id: null });
  },
  sendTemplate(_to, { template, values }) {
    const tap = TEMPLATES[template].buttons.map((b) => `[${b.text}]`);
    console.info(`[wa] alert (log mode): ${[renderTemplate(template, values), ...tap].join('\n')}`);
    return Promise.resolve({ ok: true, id: null });
  },
};

/** Meta's codes for "slow down" and "temporarily unavailable". */
const RETRY_CODES = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056, 133004]);
export const canRetry = (code: number): boolean => RETRY_CODES.has(code);

/** Network errors that happen before anything is sent. */
const NOT_SENT = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/**
 * Longer than fetch's own 10-second connect limit, so "couldn't connect" is told apart from
 * "connected, but no answer".
 */
export const SEND_TIMEOUT_MS = 12_000;

export function networkFailure(error: unknown): SendResult {
  const code = (error as { cause?: { code?: string } } | null)?.cause?.code ?? '';
  return NOT_SENT.has(code)
    ? { ok: false, id: null, error: 'network', retry: true }
    : { ok: false, id: null, error: 'unsure', retry: false, unsure: true };
}

/** A reply as Meta wants it: text, up to 3 buttons, or a list behind one button. */
function content({ text, buttons, list }: Reply): object {
  if (buttons)
    return {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text },
        action: { buttons: buttons.map((reply) => ({ type: 'reply', reply })) },
      },
    };
  if (list)
    return {
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text },
        action: { button: list.button, sections: [{ rows: list.rows }] },
      },
    };
  return { type: 'text', text: { preview_url: false, body: text.slice(0, 4096) } };
}

/** A template's button: the id a tap sends back, or the end of the address it opens. */
const templateButton = (template: AlertMessage['template'], value: string, i: number) =>
  TEMPLATES[template].buttons[i]?.kind === 'view'
    ? { sub_type: 'url', parameters: [{ type: 'text', text: value }] }
    : { sub_type: 'quick_reply', parameters: [{ type: 'payload', payload: value }] };

const META = 'https://graph.facebook.com';

function graphSender(
  phoneNumberId: string,
  token: string,
  version: string,
  base: string,
): WaSender {
  async function post(message: object, ref: string, signal?: AbortSignal): Promise<SendResult> {
    let res: Response;
    try {
      res = await fetch(`${base}/${version}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          biz_opaque_callback_data: ref,
          ...message,
        }),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      return networkFailure(error);
    }
    const json = (await res.json().catch(() => ({}))) as {
      messages?: { id: string }[];
      error?: { code?: number };
    };
    if (res.ok) return { ok: true, id: json.messages?.[0]?.id ?? null };
    const code = json.error?.code;
    return {
      ok: false,
      id: null,
      error: String(code ?? res.status),
      retry: res.status >= 500 || res.status === 429 || (code !== undefined && canRetry(code)),
    };
  }
  return {
    name: 'graph',
    send: (to, reply, ref, signal) => post({ to, ...content(reply) }, ref, signal),
    sendTemplate: (to, { template, values, buttons }, ref, signal) =>
      post(
        {
          to,
          type: 'template',
          template: {
            name: template,
            language: { code: TEMPLATE_LANGUAGE },
            components: [
              { type: 'body', parameters: values.map((text) => ({ type: 'text', text })) },
              ...buttons.map((value, i) => ({
                type: 'button',
                index: String(i),
                ...templateButton(template, value, i),
              })),
            ],
          },
        },
        ref,
        signal,
      ),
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
      if (env.WA_GRAPH_URL && env.VERCEL_ENV === 'production') {
        throw new WaConfigError('WA_GRAPH_URL is not allowed in production');
      }
      return graphSender(
        env.WA_PHONE_NUMBER_ID,
        env.WA_ACCESS_TOKEN,
        env.WA_GRAPH_VERSION || 'v25.0',
        env.WA_GRAPH_URL || META,
      );
    case undefined:
    case '':
      throw new WaConfigError('WA_SEND_MODE is not set');
    default:
      throw new WaConfigError(`Unknown WA_SEND_MODE "${env.WA_SEND_MODE}"`);
  }
}

/** The sender for this deployment, from its environment variables. */
export const waSenderFromEnv = (): WaSender =>
  selectWaSender({
    WA_SEND_MODE: process.env.WA_SEND_MODE,
    WA_PHONE_NUMBER_ID: process.env.WA_PHONE_NUMBER_ID,
    WA_ACCESS_TOKEN: process.env.WA_ACCESS_TOKEN,
    WA_GRAPH_VERSION: process.env.WA_GRAPH_VERSION,
    WA_GRAPH_URL: process.env.WA_GRAPH_URL,
    VERCEL_ENV: process.env.VERCEL_ENV,
  });
