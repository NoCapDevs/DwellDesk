import { normalizeIndianPhone } from '@dwelldesk/core';
import { z } from 'zod';

/** The parts of Supabase's Send SMS hook body we use. Auth sends phones without `+`. */
const schema = z.object({
  user: z.object({ phone: z.string().min(1) }),
  sms: z.object({ otp: z.string().regex(/^\d{4,10}$/) }),
});

export type SmsRequest = { phone: string; otp: string };

export class SmsPayloadError extends Error {}

export function parseSmsPayload(body: string): SmsRequest {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new SmsPayloadError('Body is not JSON');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new SmsPayloadError('Body is missing the phone or code');
  let phone: string;
  try {
    phone = normalizeIndianPhone(parsed.data.user.phone);
  } catch {
    throw new SmsPayloadError('Only Indian mobile numbers can receive codes');
  }
  return { phone, otp: parsed.data.sms.otp };
}

/** "+919876543210" → "+91•••••43210" for logs. */
export function maskPhone(phone: string): string {
  return `${phone.slice(0, 3)}•••••${phone.slice(-5)}`;
}
