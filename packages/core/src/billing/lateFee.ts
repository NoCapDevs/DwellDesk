import { diffDays, type LocalDate } from '../dates';
import { MoneyError, min, paise, ZERO, type Paise } from '../money';

export type LateFeeRule =
  | { readonly kind: 'none' }
  | { readonly kind: 'flat'; readonly amount: Paise; readonly graceDays: number }
  | {
      readonly kind: 'perDay';
      readonly amountPerDay: Paise;
      readonly graceDays: number;
      /** Maximum total late fee for one invoice; null = no cap. */
      readonly cap: Paise | null;
    };

function assertWholeRupees(value: Paise, label: string): void {
  if (value < 0 || value % 100 !== 0) {
    throw new MoneyError(`${label} must be a non-negative whole-rupee amount`);
  }
}

export function validateLateFeeRule(rule: LateFeeRule): LateFeeRule {
  switch (rule.kind) {
    case 'none':
      return rule;
    case 'flat':
      assertWholeRupees(rule.amount, 'Late fee');
      break;
    case 'perDay':
      assertWholeRupees(rule.amountPerDay, 'Late fee per day');
      if (rule.cap !== null) assertWholeRupees(rule.cap, 'Late fee cap');
      break;
  }
  if (!Number.isInteger(rule.graceDays) || rule.graceDays < 0) {
    throw new MoneyError('Grace days must be a whole number ≥ 0');
  }
  return rule;
}

/**
 * Total late fee owed on one invoice as of `asOf`. The caller posts the difference against
 * late-fee lines already charged, so this stays idempotent across daily runs.
 */
export function lateFeeFor(
  rule: LateFeeRule,
  dueDate: LocalDate,
  asOf: LocalDate,
  outstanding: Paise,
): Paise {
  validateLateFeeRule(rule);
  if (rule.kind === 'none' || outstanding <= 0) return ZERO;
  const lateDays = diffDays(dueDate, asOf) - rule.graceDays;
  if (lateDays <= 0) return ZERO;
  if (rule.kind === 'flat') return rule.amount;
  const total = paise(rule.amountPerDay * lateDays);
  return rule.cap === null ? total : min(total, rule.cap);
}
