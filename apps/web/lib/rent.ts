import {
  buildInvoice,
  dueBillPeriods,
  dueDateFor,
  maxDate,
  minDate,
  lateFeeFor,
  sub,
  type AddOn,
  type BillingPeriod,
  type LateFeeRule,
  type LocalDate,
  type Paise,
} from '@dwelldesk/core';
import { loadRentFacts, type RentFacts } from '@/lib/rent-facts';
import type { Supabase } from '@/lib/supabase/server';

/** What decides which bills and late fees are due. */
export type BillingFacts = Pick<RentFacts, 'people' | 'late_bills' | 'rules'>;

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
  /** Counted up to this day: today, or the day their payment was sent. */
  asOf: LocalDate;
}
export type DueBills =
  | { ready: false; reason: 'no_billing_mode' }
  | { ready: true; bills: BillDraft[]; lateFees: LateFeeDraft[] };

function lateFeeRule(s: NonNullable<RentFacts['rules']>): LateFeeRule {
  if (s.late_fee_kind === 'flat') {
    return { kind: 'flat', amount: s.late_fee_amount, graceDays: s.late_fee_grace_days };
  }
  if (s.late_fee_kind === 'per_day') {
    return {
      kind: 'perDay',
      amountPerDay: s.late_fee_amount,
      graceDays: s.late_fee_grace_days,
      cap: s.late_fee_cap,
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

/** The bills and late fees that are due and not there yet: rules in packages/core, no database. */
export function dueBills({ people, late_bills, rules }: BillingFacts, today: LocalDate): DueBills {
  if (!rules?.billing_mode) return { ready: false, reason: 'no_billing_mode' };
  const mode = rules.billing_mode;

  const bills: BillDraft[] = [];
  for (const t of people) {
    // Pending applications (1.7) are billed only once approved.
    if (t.status !== 'active') continue;
    const periods = dueBillPeriods({
      mode,
      joinDate: t.join_date,
      billFrom: t.bill_from,
      moveOut: t.move_out_date,
      today,
      billed: new Set(t.billed_from),
    });
    for (const period of periods) {
      const draft = buildInvoice({
        period,
        stay: { from: t.bill_from ?? t.join_date, to: t.move_out_date },
        terms: t.terms.map((x) => ({
          id: x.id,
          effectiveFrom: x.from,
          monthlyRent: x.rent,
          addOns: addOnsOf(x.add_ons),
        })),
        assignments: t.beds.map((b) => ({ id: b.id, bedId: b.bed_id, from: b.from, to: b.to })),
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
        tenantName: t.name,
        period,
        // A first, part-month bill is never due before the stay starts (no instant late fee).
        dueDate: maxDate(dueDateFor(period, rules.due_day), t.bill_from ?? t.join_date),
        lines,
        total: lines.reduce((s, l) => s + l.amount, 0) as Paise,
      });
    }
  }

  const rule = lateFeeRule(rules);
  const lateFees = late_bills.flatMap((b) => {
    const asOf = b.sent_on ? minDate(b.sent_on, today) : today;
    const amount = sub(lateFeeFor(rule, b.due_date, asOf, b.outstanding), b.fees);
    return amount > 0 ? [{ invoiceId: b.id, tenancyId: b.tenancy_id, amount, asOf }] : [];
  });
  return { ready: true, bills, lateFees };
}

/**
 * Bills due for one building (spec docs/specs/2026-12-13-rent-and-payments). Runs as the
 * signed-in owner; the database refuses everyone else and ignores periods already billed.
 */
export async function findDueBills(
  supabase: Supabase,
  propertyId: string,
  today: LocalDate,
): Promise<DueBills> {
  return dueBills(await loadRentFacts(supabase, propertyId), today);
}

/** Creates the bills and late fees found by `findDueBills`. Safe to repeat. */
export async function createDueBills(supabase: Supabase, due: DueBills): Promise<number> {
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
      p_as_of: f.asOf,
    });
    if (error) throw error;
  }
  return created;
}
