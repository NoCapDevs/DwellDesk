import { z } from 'zod';
import { isValidUpiId, rupees, type Paise } from '@dwelldesk/core';

const wholeNumber = (label: string, min: number, max: number) =>
  z.coerce
    .number({ error: `Enter ${label}` })
    .int(`Enter a whole number for ${label}`)
    .min(min, `${label[0]!.toUpperCase()}${label.slice(1)} must be at least ${min}`)
    .max(max, `${label[0]!.toUpperCase()}${label.slice(1)} must be at most ${max}`);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} letters`)
    .transform((v) => (v === '' ? null : v));

/** Mirrors the property_settings check constraints, so the DB rarely has to reject. */
export const propertySchema = z
  .object({
    propertyId: z.uuid().optional(),
    name: z.string().trim().min(1, 'Enter the PG name').max(120),
    area: optionalText(120).optional().default(''),
    city: z.string().trim().min(1, 'Enter the city').max(80),
    address: optionalText(500),
    upiId: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidUpiId(v), 'Enter a UPI ID like yourname@okhdfc')
      .transform((v) => (v === '' ? null : v)),
    payeeName: optionalText(80),
    billingMode: z.enum(['calendar', 'anniversary'], { error: 'Choose how rent months work' }),
    dueDay: wholeNumber('the due day', 1, 31),
    depositMonths: wholeNumber('deposit months', 0, 3).default(2),
    noticeDays: wholeNumber('notice days', 0, 180),
    lockInMonths: wholeNumber('lock-in months', 0, 24),
    houseRules: optionalText(3000).optional().default(''),
    idRetentionDays: wholeNumber('the days to keep ID photos', 30, 3650).default(180),
    lateFeeKind: z.enum(['none', 'flat', 'per_day'], { error: 'Choose a late fee option' }),
    lateFeeRupees: z.coerce.number().int('Whole rupees only').min(0).max(100_000).default(0),
    lateFeeGraceDays: z.coerce.number().int().min(0).max(31).default(0),
    lateFeeCapRupees: z
      .union([z.literal(''), z.coerce.number().int('Whole rupees only').min(1).max(1_000_000)])
      .default(''),
  })
  .superRefine((v, ctx) => {
    if (v.lateFeeKind !== 'none' && v.lateFeeRupees <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['lateFeeRupees'],
        message: 'Enter the late fee amount',
      });
    }
  });

export type PropertyInput = z.infer<typeof propertySchema>;

export interface SettingsUpdate {
  upi_id: string | null;
  payee_name: string | null;
  billing_mode: 'calendar' | 'anniversary';
  due_day: number;
  deposit_months: number;
  notice_days: number;
  lock_in_months: number;
  house_rules: string | null;
  id_retention_days: number;
  late_fee_kind: 'none' | 'flat' | 'per_day';
  late_fee_amount: Paise;
  late_fee_grace_days: number;
  late_fee_cap: Paise | null;
}

/** Form values (rupees) → DB row (paise). */
export function toSettingsRow(v: PropertyInput): SettingsUpdate {
  const none = v.lateFeeKind === 'none';
  return {
    upi_id: v.upiId,
    payee_name: v.payeeName,
    billing_mode: v.billingMode,
    due_day: v.dueDay,
    deposit_months: v.depositMonths,
    notice_days: v.noticeDays,
    lock_in_months: v.lockInMonths,
    house_rules: v.houseRules ?? null,
    id_retention_days: v.idRetentionDays,
    late_fee_kind: v.lateFeeKind,
    late_fee_amount: none ? rupees(0) : rupees(v.lateFeeRupees),
    late_fee_grace_days: none ? 0 : v.lateFeeGraceDays,
    late_fee_cap:
      v.lateFeeKind === 'per_day' && v.lateFeeCapRupees !== '' ? rupees(v.lateFeeCapRupees) : null,
  };
}
