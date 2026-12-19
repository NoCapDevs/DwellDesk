'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { isValidLayout, roomSizes, rupees, type FloorPlan } from '@dwelldesk/core';
import { fail, fromDb, fromZod, ok, type ActionResult } from '@/lib/action';
import { rememberProperty, requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { DEPOSITS, DUE_DAYS, LOCK_INS, NOTICES, PG_TYPES } from './options';

type State = ActionResult | null;

/** The PG being set up: the current one, which must belong to this owner and not be live. */
async function setupPg(form: FormData) {
  const ctx = await requireOwner();
  const id = z.uuid().safeParse(form.get('propertyId'));
  const pg = id.success ? ctx.properties.find((p) => p.id === id.data) : undefined;
  if (!pg) redirect('/setup');
  return { ctx, pg };
}

// ① Your PG ------------------------------------------------------------------
const details = z.object({
  name: z.string().trim().min(1, "Enter your PG's name").max(120, 'Keep it under 120 letters'),
  place: z.string().trim().min(1, 'Enter the area and city').max(200, 'Keep it under 200 letters'),
  pgType: z.enum(PG_TYPES.map((t) => t.value) as [string, ...string[]], {
    error: 'Pick the kind of PG',
  }),
  upiId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9]{1,63}$/, 'Enter a UPI ID like name@okaxis'),
});

export async function saveDetails(_prev: State, form: FormData): Promise<State> {
  const ctx = await requireOwner();
  const parsed = details.safeParse({
    name: form.get('name'),
    place: form.get('place'),
    pgType: form.get('pgType') ?? undefined,
    upiId: form.get('upiId'),
  });
  if (!parsed.success) return fromZod(parsed.error);
  const existing = z.uuid().safeParse(form.get('propertyId'));
  if (existing.success && !ctx.properties.some((p) => p.id === existing.data && !p.live)) {
    redirect('/setup');
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('save_pg_details', {
    p_org_id: ctx.orgId,
    // Generated types say string; the function takes null to create a new PG.
    p_property_id: (existing.success ? existing.data : null) as string,
    p_name: parsed.data.name,
    p_place: parsed.data.place,
    p_type: parsed.data.pgType as (typeof PG_TYPES)[number]['value'],
    p_upi: parsed.data.upiId,
  });
  if (error) {
    if (error.code === '23505')
      return fail('duplicate', 'You already have a PG with this name.', {
        name: 'You already have a PG with this name.',
      });
    if (error.code === '22023' && /area|city/i.test(error.message))
      return fail('invalid_input', error.message, { place: error.message });
    return fromDb(error);
  }
  await rememberProperty(data);
  revalidatePath('/', 'layout');
  redirect('/setup?step=2');
}

// ② Rent rules ---------------------------------------------------------------
const oneOf = <T extends number>(values: readonly T[], message: string) =>
  z.coerce.number().refine((n) => (values as readonly number[]).includes(n), message);

const rules = z.object({
  dueDay: oneOf(DUE_DAYS, 'Pick when rent is due').or(z.coerce.number().int().min(1).max(31)),
  depositMonths: oneOf(
    DEPOSITS.map((d) => d.value),
    'Pick a deposit',
  ),
  noticeDays: oneOf(NOTICES, 'Pick a notice period').or(z.coerce.number().int().min(0).max(180)),
  lockInMonths: oneOf(LOCK_INS, 'Pick a lock-in').or(z.coerce.number().int().min(0).max(24)),
  lateFee: z.string().regex(/^(none|flat|per_day):\d{1,9}:\d{1,2}$/, 'Pick a late fee'),
});

export async function saveRules(_prev: State, form: FormData): Promise<State> {
  const { pg } = await setupPg(form);
  const parsed = rules.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fromZod(parsed.error);
  const [kind, amount, grace] = parsed.data.lateFee.split(':') as [
    'none' | 'flat' | 'per_day',
    string,
    string,
  ];
  const supabase = await createClient();
  const { error } = await supabase
    .from('property_settings')
    .update({
      due_day: parsed.data.dueDay,
      deposit_months: parsed.data.depositMonths,
      notice_days: parsed.data.noticeDays,
      lock_in_months: parsed.data.lockInMonths,
      late_fee_kind: kind,
      late_fee_amount: kind === 'none' ? 0 : Number(amount),
      late_fee_grace_days: kind === 'none' ? 0 : Number(grace),
      late_fee_cap: null,
      billing_mode: 'calendar',
    })
    .eq('property_id', pg.id);
  if (error) return fromDb(error);
  const step = await supabase.rpc('set_setup_step', { p_property_id: pg.id, p_step: 3 });
  if (step.error) return fromDb(step.error);
  redirect('/setup?step=3');
}

// ③ Rooms --------------------------------------------------------------------
const plan = z.array(z.object({ rooms: z.number().int(), beds: z.number().int() }));

export async function saveRooms(_prev: State, form: FormData): Promise<State> {
  const { pg } = await setupPg(form);
  let floors: FloorPlan[];
  try {
    floors = plan.parse(JSON.parse(String(form.get('plan') ?? '')));
  } catch {
    return fail('invalid_input', 'Please check the floors and rooms.');
  }
  if (!isValidLayout(floors)) return fail('invalid_input', 'Please check the floors and rooms.');

  const rents: { beds: number; rent: number }[] = [];
  const fieldErrors: Record<string, string> = {};
  for (const size of roomSizes(floors)) {
    const raw = String(form.get(`rent-${size}`) ?? '').replace(/[,\s₹]/g, '');
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || n < 1 || n > 1_000_000) {
      fieldErrors[`rent-${size}`] = 'Enter the rent per bed in rupees';
    } else {
      rents.push({ beds: size, rent: rupees(n) });
    }
  }
  if (Object.keys(fieldErrors).length > 0)
    return fail('invalid_input', 'Enter the rent per bed for every room size.', fieldErrors);

  const supabase = await createClient();
  const layout = await supabase.rpc('setup_layout', {
    p_property_id: pg.id,
    p_floors: floors.map((f) => ({ rooms: f.rooms, beds: f.beds })),
  });
  if (layout.error) return fromDb(layout.error);
  const std = await supabase.rpc('set_standard_rents', { p_property_id: pg.id, p_rents: rents });
  if (std.error) return fromDb(std.error);
  const step = await supabase.rpc('set_setup_step', { p_property_id: pg.id, p_step: 4 });
  if (step.error) return fromDb(step.error);
  redirect('/setup?step=4');
}

// ④ Wardens ------------------------------------------------------------------
const warden = z.object({
  fullName: z.string().trim().min(1, "Enter the warden's name").max(120),
  email: z.email('Enter a valid email address').transform((e) => e.toLowerCase()),
});

export async function addSetupWarden(_prev: State, form: FormData): Promise<State> {
  const { ctx, pg } = await setupPg(form);
  const parsed = warden.safeParse({ fullName: form.get('fullName'), email: form.get('email') });
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('invite_staff_email', {
    p_org_id: ctx.orgId,
    p_email: parsed.data.email,
    p_property_ids: [pg.id],
    p_full_name: parsed.data.fullName,
  });
  if (error) return fromDb(error);
  revalidatePath('/setup');
  return ok(undefined);
}

export async function removeSetupWarden(form: FormData): Promise<void> {
  await setupPg(form);
  const id = z.uuid().safeParse(form.get('inviteId'));
  if (id.success) {
    const supabase = await createClient();
    const { error } = await supabase.rpc('revoke_staff_invite', { p_invite_id: id.data });
    if (error) throw error;
  }
  revalidatePath('/setup');
}

export async function saveWardens(form: FormData): Promise<void> {
  const { pg } = await setupPg(form);
  const supabase = await createClient();
  const self = await supabase.rpc('set_self_managed', {
    p_property_id: pg.id,
    p_self: form.get('selfManaged') === 'on',
  });
  if (self.error) throw self.error;
  const step = await supabase.rpc('set_setup_step', { p_property_id: pg.id, p_step: 5 });
  if (step.error) throw step.error;
  redirect('/setup?step=5');
}

// ⑤ Go live ------------------------------------------------------------------
export async function goLive(_prev: State, form: FormData): Promise<State> {
  const { pg } = await setupPg(form);
  const supabase = await createClient();
  const { error } = await supabase.rpc('go_live', { p_property_id: pg.id });
  if (error) return fromDb(error);
  revalidatePath('/', 'layout');
  redirect('/setup/live');
}

/** Leave "Add a PG" for a PG that is already live. */
export async function cancelSetup(): Promise<void> {
  const ctx = await requireOwner();
  const live = ctx.properties.find((p) => p.live);
  if (live) await rememberProperty(live.id);
  redirect(live ? '/owner' : '/setup');
}
