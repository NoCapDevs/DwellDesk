import { formatINR, localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import type { Tone } from '@dwelldesk/ui';
import { monthName } from '@/lib/month';

/**
 * The words for a bill and its payment, the same for the owner, the warden and the resident.
 * The database decides the state (`bill_status`). Spec: docs/specs/2026-12-27-rent-proof/spec.md
 */
export const BILL_STATES = [
  'paid',
  'part_paid',
  'not_paid',
  'flagged',
  'waiting',
  'screenshot_needed',
  'part_cash',
] as const;
export type BillState = (typeof BILL_STATES)[number];

export const STATE: Record<BillState, { label: string; tone: Tone }> = {
  not_paid: { label: 'Not paid', tone: 'attention' },
  part_cash: { label: 'Part cash, rest due', tone: 'warn' },
  waiting: { label: 'Waiting for approval', tone: 'info' },
  screenshot_needed: { label: 'Screenshot needed', tone: 'warn' },
  flagged: { label: 'Flagged', tone: 'bad' },
  part_paid: { label: 'Part paid', tone: 'attention' },
  paid: { label: 'Paid', tone: 'good' },
};

export const FLAG_REASONS = ['short', 'not_found', 'unclear', 'cash_wrong', 'other'] as const;
export type FlagReason = (typeof FLAG_REASONS)[number];
export const FLAG: Record<FlagReason, string> = {
  short: 'Amount is less than the bill',
  not_found: 'I can’t find this payment',
  unclear: 'Screenshot is wrong or unclear',
  cash_wrong: 'Cash amount is wrong',
  other: 'Other',
};
/** The same reasons, as the resident reads them. */
export const FLAG_FOR_TENANT: Record<FlagReason, string> = {
  short: 'The amount is less than the bill',
  not_found: 'The payment wasn’t found',
  unclear: 'The screenshot is wrong or unclear',
  cash_wrong: 'The cash amount needs a check',
  other: 'Something needs a check',
};

export interface BillName {
  kind: 'rent' | 'one_off' | 'opening' | 'deposit';
  periodFrom: LocalDate | null;
  dueDate: LocalDate;
}
/** "December rent", "Security deposit". `line` names a one-off charge. */
export function billName(b: BillName, line?: string): string {
  if (b.kind === 'rent') return `${monthName(b.periodFrom ?? b.dueDate)} rent`;
  if (b.kind === 'deposit') return 'Security deposit';
  if (b.kind === 'opening') return 'Earlier dues';
  return line ?? 'Extra charge';
}

export const inr = (n: number) => formatINR(n as Paise);
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** What was sent for a bill. */
export interface SentPayment {
  cash: number;
  cashBy: string | null;
  cashConfirmed: boolean;
  claimed: boolean;
  disputed: boolean;
  screenshots: number;
  /** What the screenshots should show together. */
  rest: number;
  asked: boolean;
}

/** The one line that tells the owner what to check. */
export function verdict(
  s: SentPayment,
  resident: string,
  hasWarden: boolean,
  warden?: string | null,
): { tone: 'good' | 'info' | 'warn' | 'bad'; text: string } {
  const name = firstName(resident);
  const by = s.cashBy ?? 'Your warden';
  const show = `${s.screenshots > 1 ? 'The screenshots together' : 'The screenshot'} should show ${inr(s.rest)}`;
  if (s.asked) return { tone: 'warn', text: `Waiting for ${name} to send another screenshot` };
  if (s.disputed)
    return { tone: 'bad', text: `${name} says the ${inr(s.cash)} cash entry is wrong` };
  if (s.screenshots > 0 && s.rest > 0)
    return {
      tone: 'info',
      text: s.cash > 0 ? `Rest paid with cash, please verify. ${show}` : show,
    };
  if (s.claimed && s.cash === 0)
    return {
      tone: 'warn',
      text: hasWarden
        ? `${name} says they paid cash. ${warden ?? 'Your warden'} hasn’t recorded it yet`
        : `${name} says they paid cash. Approve only if you have it`,
    };
  if (s.cash === 0)
    return { tone: 'warn', text: `Nothing to check yet. Ask ${name} to send it again` };
  if (s.rest > 0)
    return {
      tone: 'warn',
      text: `${inr(s.cash)} cash received. Waiting for ${name} to pay the remaining ${inr(s.rest)}`,
    };
  if (!s.cashConfirmed) return { tone: 'warn', text: `${name} hasn’t confirmed this cash yet` };
  return { tone: 'good', text: `${by} and ${name} both say it was paid in cash` };
}

export const asDate = (d: string | null) => (d === null ? null : localDate(d));
