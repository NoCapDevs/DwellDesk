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
            z.object({ value: z.object({ messages: z.array(z.unknown()).optional() }).loose() }),
          )
          .optional(),
      }),
    )
    .optional(),
});

/**
 * Messages in a Cloud API webhook body. Delivery statuses and anything malformed are skipped;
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
        const { id, from, type, text, interactive } = m.data;
        if (type === 'text' && text) {
          out.push({ id, from, kind: 'text', body: text.body.slice(0, 4096) });
        } else if (type === 'interactive' || type === 'button') {
          const tapped = interactive?.button_reply?.id ?? interactive?.list_reply?.id;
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
