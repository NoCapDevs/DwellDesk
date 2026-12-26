import { z } from 'zod';

/** One message someone sent to the DwellDesk number. */
export interface InboundMessage {
  /** Meta's message id (`wamid…`); used to ignore retries. */
  id: string;
  /** Sender's WhatsApp number: country code first, no +. */
  from: string;
  kind: 'text' | 'button' | 'other';
  /** Text typed, or the id of the button tapped; null for anything else (voice, image…). */
  body: string | null;
}

const message = z.object({
  id: z.string().min(1).max(200),
  from: z.string().regex(/^[1-9][0-9]{7,14}$/),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  /** A tap on a template's quick-reply button. */
  button: z.object({ payload: z.string() }).optional(),
  interactive: z
    .object({
      button_reply: z.object({ id: z.string() }).optional(),
      list_reply: z.object({ id: z.string() }).optional(),
    })
    .optional(),
});

const webhook = z.object({
  entry: z
    .array(
      z.object({
        changes: z
          .array(
            z.object({
              value: z
                .object({
                  messages: z.array(z.unknown()).optional(),
                  statuses: z.array(z.unknown()).optional(),
                })
                .loose(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
});

/**
 * Messages in a Cloud API webhook body. Anything malformed is skipped;
 * one bad message never hides the others.
 */
export function parseInbound(json: unknown): InboundMessage[] {
  const parsed = webhook.safeParse(json);
  if (!parsed.success) return [];
  const out: InboundMessage[] = [];
  for (const entry of parsed.data.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const raw of change.value.messages ?? []) {
        const m = message.safeParse(raw);
        if (!m.success) continue;
        const { id, from, type, text, interactive, button } = m.data;
        if (type === 'text' && text) {
          out.push({ id, from, kind: 'text', body: text.body.slice(0, 4096) });
        } else if (type === 'interactive' || type === 'button') {
          const tapped =
            interactive?.button_reply?.id ?? interactive?.list_reply?.id ?? button?.payload;
          out.push(
            tapped
              ? { id, from, kind: 'button', body: tapped.slice(0, 256) }
              : { id, from, kind: 'other', body: null },
          );
        } else {
          out.push({ id, from, kind: 'other', body: null });
        }
      }
    }
  }
  return out;
}

/** Meta's news about a message we sent. */
export interface DeliveryStatus {
  id: string;
  /** Our own id for the message, when Meta returns it. */
  ref: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  /** Meta's error code when it failed. */
  error: string;
}

const statusUpdate = z.object({
  id: z.string().min(1).max(200),
  status: z.enum(['sent', 'delivered', 'read', 'failed']),
  biz_opaque_callback_data: z.string().max(512).optional().catch(undefined),
  errors: z.array(z.object({ code: z.number() })).optional(),
});

export function parseStatuses(json: unknown): DeliveryStatus[] {
  const parsed = webhook.safeParse(json);
  if (!parsed.success) return [];
  return (parsed.data.entry ?? []).flatMap((entry) =>
    (entry.changes ?? []).flatMap((change) =>
      (change.value.statuses ?? []).flatMap((raw) => {
        const s = statusUpdate.safeParse(raw);
        if (!s.success) return [];
        const { id, status, errors, biz_opaque_callback_data: ref = '' } = s.data;
        return [
          { id, ref, status, error: status === 'failed' ? String(errors?.[0]?.code ?? '') : '' },
        ];
      }),
    ),
  );
}
