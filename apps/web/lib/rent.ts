import {
  buildInvoice,
  dueBillPeriods,
  dueDateFor,
  maxDate,
  lateFeeFor,
  localDate,
  sub,
  type AddOn,
  type BillingPeriod,
  type LateFeeRule,
  type LocalDate,
  type Paise,
  type TenancyTerm,
} from '@dwelldesk/core';
import type { Supabase } from '@/lib/supabase/server';

/**
 * Bills due for one building (spec docs/specs/2026-12-13-rent-and-payments). Runs as the
 * signed-in owner; the database refuses everyone else and ignores periods already billed.
 */
export interface BillDraft {
  tenancyId: string;
  tenantName: string;
  period: BillingPeriod;
  dueDate: LocalDate;
  lines: {
    kind: 'rent' | 'addon';
    description: string;
    from: LocalDate;
    to: LocalDate;
    amount: Paise;
  }[];
  total: Paise;
}
export interface LateFeeDraft {
  invoiceId: string;
  tenancyId: string;
  amount: Paise;
}
export type DueBills =
  | { ready: false; reason: 'no_billing_mode' }
  | { ready: true; bills: BillDraft[]; lateFees: LateFeeDraft[] };

function lateFeeRule(s: {
  late_fee_kind: 'none' | 'flat' | 'per_day';
  late_fee_amount: number;
  late_fee_grace_days: number;
  late_fee_cap: number | null;
}): LateFeeRule {
  if (s.late_fee_kind === 'flat') {
    return { kind: 'flat', amount: s.late_fee_amount as Paise, graceDays: s.late_fee_grace_days };
  }
  if (s.late_fee_kind === 'per_day') {
    return {
      kind: 'perDay',
      amountPerDay: s.late_fee_amount as Paise,
      graceDays: s.late_fee_grace_days,
      cap: s.late_fee_cap as Paise | null,
    };
  }
  return { kind: 'none' };
}

function addOnsOf(value: unknown): AddOn[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v: unknown) => {
    if (typeof v !== 'object' || v === null) return [];
    const o = v as Record<string, unknown>;
    return typeof o.code === 'string' &&
      typeof o.label === 'string' &&
      typeof o.monthly_amount === 'number'
      ? [{ code: o.code, label: o.label, monthlyAmount: o.monthly_amount as Paise }]
      : [];
  });
}

export async function findDueBills(
  supabase: Supabase,
  propertyId: string,
  today: LocalDate,
): Promise<DueBills> {
  const { data: settings, error: sErr } = await supabase
    .from('property_settings')
    .select(
      'billing_mode, due_day, late_fee_kind, late_fee_amount, late_fee_grace_days, late_fee_cap',
    )
    .eq('property_id', propertyId)
    .maybeSingle();
  if (sErr) throw sErr;
  if (!settings?.billing_mode) return { ready: false, reason: 'no_billing_mode' };
  const mode = settings.billing_mode;

  const { data: tenancies, error: tErr } = await supabase
    .from('tenancies')
    .select('id, join_date, bill_from, move_out_date, tenants(full_name)')
    .eq('property_id', propertyId)
    // Pending applications (1.7) are billed only once approved.
    .eq('status', 'active');
  if (tErr) throw tErr;
  if (tenancies.length === 0) return { ready: true, bills: [], lateFees: [] };
  const ids = tenancies.map((t) => t.id);

  const [terms, assignments, invoices, feeLines] = await Promise.all([
    supabase
      .from('tenancy_terms')
      .select('id, tenancy_id, effective_from, monthly_rent, add_ons')
      .in('tenancy_id', ids),
    supabase
      .from('bed_assignments')
      .select('id, tenancy_id, bed_id, from_date, to_date')
      .in('tenancy_id', ids)
      .neq('status', 'cancelled'),
    supabase
      .from('invoice_balances')
      .select('id, tenancy_id, kind, period_from, due_date, outstanding')
      .eq('property_id', propertyId),
    supabase
      .from('invoice_lines')
      .select('invoice_id, amount')
      .in('tenancy_id', ids)
      .eq('kind', 'late_fee'),
  ]);
  for (const r of [terms, assignments, invoices, feeLines]) if (r.error) throw r.error;

  const bills: BillDraft[] = [];
  for (const t of tenancies) {
    const billed = new Set(
      invoices
        .data!.filter((i) => i.tenancy_id === t.id && i.kind === 'rent')
        .map((i) => i.period_from!),
    );
    const joinDate = localDate(t.join_date);
    const billFrom = t.bill_from ? localDate(t.bill_from) : null;
    const moveOut = t.move_out_date ? localDate(t.move_out_date) : null;
    const periods = dueBillPeriods({ mode, joinDate, billFrom, moveOut, today, billed });
    if (periods.length === 0) continue;

    const tenancyTerms: TenancyTerm[] = terms
      .data!.filter((x) => x.tenancy_id === t.id)
      .map((x) => ({
        id: x.id,
        effectiveFrom: localDate(x.effective_from),
        monthlyRent: x.monthly_rent as Paise,
        addOns: addOnsOf(x.add_ons),
      }));
    const stays = assignments
      .data!.filter((a) => a.tenancy_id === t.id)
      .map((a) => ({
        id: a.id,
        bedId: a.bed_id,
        from: localDate(a.from_date),
        to: a.to_date ? localDate(a.to_date) : null,
      }));

    for (const period of periods) {
      const draft = buildInvoice({
        period,
        stay: { from: billFrom ?? joinDate, to: moveOut },
        terms: tenancyTerms,
        assignments: stays,
      });
      const lines = draft.lines
        .filter((l) => l.amount > 0)
        .map((l) => ({
          kind: l.kind,
          description: l.description,
          from: l.from,
          to: l.to,
          amount: l.amount,
        }));
      if (lines.length === 0) continue;
      bills.push({
        tenancyId: t.id,
        tenantName: t.tenants?.full_name ?? '',
        period,
        // A first, part-month bill is never due before the stay starts (no instant late fee).
        dueDate: maxDate(dueDateFor(period, settings.due_day), billFrom ?? joinDate),
        lines,
        total: lines.reduce((s, l) => s + l.amount, 0) as Paise,
      });
    }
  }

  const rule = lateFeeRule(settings);
  const lateFees: LateFeeDraft[] = [];
  if (rule.kind !== 'none') {
    for (const inv of invoices.data!) {
      if (inv.kind !== 'rent' || !inv.outstanding || inv.outstanding <= 0) continue;
      const owed = lateFeeFor(rule, localDate(inv.due_date), today, inv.outstanding as Paise);
      const charged = feeLines
        .data!.filter((l) => l.invoice_id === inv.id)
        .reduce((s, l) => s + l.amount, 0) as Paise;
      const amount = sub(owed, charged);
      if (amount > 0) lateFees.push({ invoiceId: inv.id!, tenancyId: inv.tenancy_id, amount });
    }
  }
  return { ready: true, bills, lateFees };
}

/** Creates the bills and late fees found by `findDueBills`. Safe to repeat. */
export async function createDueBills(
  supabase: Supabase,
  due: DueBills,
  today: LocalDate,
): Promise<number> {
  if (!due.ready) return 0;
  let created = 0;
  for (const b of due.bills) {
    const { data, error } = await supabase.rpc('create_rent_invoice', {
      p_tenancy_id: b.tenancyId,
      p_period_from: b.period.from,
      p_period_to: b.period.to,
      p_due_date: b.dueDate,
      p_lines: b.lines,
    });
    if (error) throw error;
    if (data) created++;
  }
  for (const f of due.lateFees) {
    const { error } = await supabase.rpc('add_late_fee', {
      p_invoice_id: f.invoiceId,
      p_amount: f.amount,
      p_as_of: today,
    });
    if (error) throw error;
  }
  return created;
}
