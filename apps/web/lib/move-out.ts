import { z } from 'zod';
import { localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import { findDueBills } from '@/lib/rent';
import { createAnonClient } from '@/lib/supabase/anon';
import type { Supabase } from '@/lib/supabase/server';

/** Move-out (spec docs/specs/2026-12-13-move-out). Owner only: RLS hides all of it from wardens. */
export interface MoveOutView {
  tenancyId: string;
  name: string;
  joinDate: LocalDate;
  leavingOn: LocalDate | null;
  noticeGivenOn: LocalDate | null;
  requestOn: LocalDate | null;
  requestedOn: LocalDate | null;
  noticeDays: number;
  lockInMonths: number;
  monthlyRent: Paise;
  held: Paise;
  dues: Paise;
  waitingPayments: number;
  billsToCreate: number;
  settlement: {
    held: Paise;
    dues: Paise;
    deductions: Paise;
    fromDeposit: Paise;
    refund: Paise;
    stillOwed: Paise;
    refundMethod: string;
    refundRef: string | null;
    settledOn: LocalDate;
  } | null;
}

const ist = (ts: string) =>
  localDate(new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));

export async function loadMoveOut(
  supabase: Supabase,
  propertyId: string,
  tenancyId: string,
  today: LocalDate,
): Promise<MoveOutView | null> {
  const { data: t, error } = await supabase
    .from('tenancies')
    .select(
      'id, property_id, join_date, move_out_date, notice_given_on, notice_request_on, notice_requested_at, tenants(full_name)',
    )
    .eq('id', tenancyId)
    .eq('property_id', propertyId)
    .neq('status', 'cancelled')
    .maybeSingle();
  if (error) throw error;
  if (!t) return null;

  const [settings, terms, ledger, depositBills, balance, waiting, settlement, due] =
    await Promise.all([
      supabase
        .from('property_settings')
        .select('notice_days, lock_in_months')
        .eq('property_id', propertyId)
        .single(),
      supabase
        .from('tenancy_terms')
        .select('monthly_rent, effective_from')
        .eq('tenancy_id', tenancyId)
        .lte('effective_from', t.move_out_date ?? today)
        .order('effective_from', { ascending: false })
        .limit(1),
      supabase.from('deposit_ledger').select('kind, amount').eq('tenancy_id', tenancyId),
      supabase
        .from('invoice_balances')
        .select('paid_amount, outstanding')
        .eq('tenancy_id', tenancyId)
        .eq('kind', 'deposit'),
      supabase.from('tenancy_balances').select('due').eq('tenancy_id', tenancyId).maybeSingle(),
      supabase
        .from('payments')
        .select('id', { count: 'exact', head: true })
        .eq('tenancy_id', tenancyId)
        .eq('status', 'pending'),
      supabase.from('settlements').select('*').eq('tenancy_id', tenancyId).maybeSingle(),
      findDueBills(supabase, propertyId, today),
    ]);
  for (const r of [settings, terms, ledger, depositBills, balance, waiting, settlement])
    if (r.error) throw r.error;

  // Deposit held = ledger + the paid part of deposit bills; an unpaid deposit is not owed at move-out.
  const deposits = depositBills.data ?? [];
  const held =
    (ledger.data ?? []).reduce((n, l) => n + (l.kind === 'received' ? l.amount : -l.amount), 0) +
    deposits.reduce((n, d) => n + (d.paid_amount ?? 0), 0);
  const unpaidDeposit = deposits.reduce((n, d) => n + Math.max(0, d.outstanding ?? 0), 0);
  const s = settlement.data;
  return {
    tenancyId,
    name: t.tenants?.full_name ?? 'Resident',
    joinDate: localDate(t.join_date),
    leavingOn: t.move_out_date ? localDate(t.move_out_date) : null,
    noticeGivenOn: t.notice_given_on ? localDate(t.notice_given_on) : null,
    requestOn: t.notice_request_on ? localDate(t.notice_request_on) : null,
    requestedOn: t.notice_requested_at ? ist(t.notice_requested_at) : null,
    noticeDays: settings.data?.notice_days ?? 30,
    lockInMonths: settings.data?.lock_in_months ?? 0,
    monthlyRent: (terms.data?.[0]?.monthly_rent ?? 0) as Paise,
    held: Math.max(0, held) as Paise,
    dues: Math.max(0, (balance.data?.due ?? 0) - unpaidDeposit) as Paise,
    waitingPayments: waiting.count ?? 0,
    billsToCreate: due.ready ? due.bills.filter((b) => b.tenancyId === tenancyId).length : 0,
    settlement: s
      ? {
          held: s.held as Paise,
          dues: s.dues as Paise,
          deductions: s.deductions as Paise,
          fromDeposit: s.from_deposit as Paise,
          refund: s.refund as Paise,
          stillOwed: s.still_owed as Paise,
          refundMethod: s.refund_method,
          refundRef: s.refund_ref,
          settledOn: localDate(s.settled_on),
        }
      : null,
  };
}

const tenantSchema = z.object({
  notice_days: z.number().nullable(),
  move_out_date: z.string().nullable(),
  request_on: z.string().nullable(),
  deposit_held: z.number(),
  settlement: z
    .object({
      held: z.number(),
      dues: z.number(),
      deductions: z.number(),
      from_deposit: z.number(),
      refund: z.number(),
      still_owed: z.number(),
      refund_method: z.string(),
      settled_on: z.string(),
      items: z.array(z.object({ description: z.string(), amount: z.number() })),
    })
    .nullable(),
});
export type TenantMoveOut = z.infer<typeof tenantSchema>;

export async function loadTenantMoveOut(token: string): Promise<TenantMoveOut | null> {
  const { data, error } = await createAnonClient().rpc('tenant_move_out', { p_token: token });
  if (error) throw error;
  return data === null ? null : tenantSchema.parse(data);
}
