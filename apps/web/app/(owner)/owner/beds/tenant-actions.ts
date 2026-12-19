'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { normalizeIndianPhone, PhoneError, rupees } from '@dwelldesk/core';
import { fail, formObject, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/** Owner actions on the bed board. Spec: docs/specs/2026-12-12-tenancies/spec.md */
type State = ActionResult | null;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const amount = (message: string) =>
  z
    .string()
    .transform((v) => v.replace(/[,\s₹]/g, ''))
    .pipe(z.string().regex(/^\d{1,7}$/, message))
    .transform(Number);
const rent = amount('Enter the monthly rent in rupees').refine(
  (n) => n > 0,
  'Enter the monthly rent in rupees',
);
const food = z
  .string()
  .optional()
  .transform((v) => (v ?? '').replace(/[,\s₹]/g, ''))
  .pipe(z.string().regex(/^\d{0,7}$/, 'Enter food charges in rupees'))
  .transform((v) => (v === '' ? 0 : Number(v)));

function addOns(foodRupees: number) {
  return foodRupees > 0
    ? [{ code: 'food', label: 'Food', monthly_amount: rupees(foodRupees) }]
    : [];
}

function done(): ActionResult {
  revalidatePath('/owner/beds');
  return ok(undefined);
}

const addSchema = z.object({
  bedId: z.uuid(),
  name: z.string().trim().min(1, "Enter the resident's name").max(120),
  joinDate: date,
  rent,
  food,
});

export async function addTenant(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const raw = formObject(form);
  let phone: string;
  try {
    phone = normalizeIndianPhone(String(raw.phone ?? ''));
  } catch (e) {
    if (e instanceof PhoneError) return fail('invalid_input', e.message, { phone: e.message });
    throw e;
  }
  const parsed = addSchema.safeParse(raw);
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc('add_tenant', {
    p_bed_id: v.bedId,
    p_full_name: v.name,
    p_phone: phone,
    p_email: '',
    p_join_date: v.joinDate,
    p_monthly_rent: rupees(v.rent),
    p_add_ons: addOns(v.food),
  });
  return error ? fromDb(error) : done();
}

const rentSchema = z.object({ tenancyId: z.uuid(), from: date, rent, food });

export async function changeRent(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = rentSchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('change_rent', {
    p_tenancy_id: v.tenancyId,
    p_effective_from: v.from,
    p_monthly_rent: rupees(v.rent),
    p_add_ons: addOns(v.food),
  });
  return error ? fromDb(error) : done();
}

const moveSchema = z.object({ tenancyId: z.uuid(), bedId: z.uuid('Pick a bed'), from: date });

export async function moveTenant(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = moveSchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('move_tenant', {
    p_tenancy_id: parsed.data.tenancyId,
    p_new_bed_id: parsed.data.bedId,
    p_from: parsed.data.from,
  });
  return error ? fromDb(error) : done();
}

const leaveSchema = z.object({ tenancyId: z.uuid(), date: z.union([date, z.literal('')]) });

export async function setLeaving(_prev: State, form: FormData): Promise<State> {
  await requireOwner();
  const parsed = leaveSchema.safeParse(formObject(form));
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_move_out', {
    p_tenancy_id: parsed.data.tenancyId,
    // Empty clears the leaving date.
    p_date: parsed.data.date === '' ? (null as unknown as string) : parsed.data.date,
  });
  return error ? fromDb(error) : done();
}
