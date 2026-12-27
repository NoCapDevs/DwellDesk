import { cache } from 'react';
import { z } from 'zod';
import { localDate, type Paise } from '@dwelldesk/core';
import type { Supabase } from '@/lib/supabase/server';

/**
 * What the database works out for Rent and the owner's home (`rent_view`): the figures, every
 * resident's balance, and what decides which bills and late fees are due. It is one value, so
 * nothing is cut off after 1,000 rows. Spec: docs/specs/2026-12-27-long-lists/spec.md
 */
const paise = z
  .number()
  .int()
  .transform((n) => n as Paise);
const day = z.string().transform(localDate);
const count = z.number().int();

const schema = z.object({
  collected: paise,
  due: paise,
  late: paise,
  late_people: count,
  /** Payments waiting for the owner's OK. */
  waiting: count,
  cash: z.array(
    z.object({ id: z.string().nullable(), name: z.string().nullable(), count, amount: paise }),
  ),
  people: z.array(
    z.object({
      id: z.string(),
      status: z.enum(['pending', 'active']),
      name: z.string(),
      join_date: day,
      bill_from: day.nullable(),
      move_out_date: day.nullable(),
      /** Left on their bills, without what waits for approval. */
      due: paise,
      waiting: paise.default(0 as Paise),
      advance: paise,
      oldest_due: day.nullable(),
      terms: z.array(z.object({ id: z.string(), from: day, rent: paise, add_ons: z.unknown() })),
      beds: z.array(
        z.object({ id: z.string(), bed_id: z.string(), from: day, to: day.nullable() }),
      ),
      /** First day of each rent period that has a bill. */
      billed_from: z.array(z.string()),
    }),
  ),
  /** Unpaid rent bills past their due date; `fees` = late fees already charged on each. */
  late_bills: z.array(
    z.object({
      id: z.string(),
      tenancy_id: z.string(),
      due_date: day,
      outstanding: paise,
      fees: paise,
      /** The day everything for it was sent: no late fees after that. */
      sent_on: day.nullable(),
    }),
  ),
  rules: z
    .object({
      billing_mode: z.enum(['calendar', 'anniversary']).nullable(),
      due_day: count,
      late_fee_kind: z.enum(['none', 'flat', 'per_day']),
      late_fee_amount: paise,
      late_fee_grace_days: count,
      late_fee_cap: paise.nullable(),
    })
    .nullable(),
});
export type RentFacts = z.infer<typeof schema>;

/** Only for the PG's owner: anyone else gets null from the database, which is refused here. */
export const loadRentFacts = cache(
  async (supabase: Supabase, propertyId: string): Promise<RentFacts> => {
    const { data, error } = await supabase.rpc('rent_view', { p_property_id: propertyId });
    if (error) throw error;
    return schema.parse(data);
  },
);
