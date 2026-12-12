import { addDays, addMonthsClamped, diffDays, type LocalDate } from './dates';
import { mulDivRoundToRupee, sum, ZERO, type Paise } from './money';

/**
 * Notice and lock-in check (roadmap 1.17). Advice for the owner, never automatic:
 * the owner decides what to deduct.
 */
export interface NoticeCheckInput {
  readonly joinDate: LocalDate;
  readonly noticeDays: number;
  readonly lockInMonths: number;
  /** The day notice was given. */
  readonly givenOn: LocalDate;
  /** The last day in the bed. */
  readonly leavingOn: LocalDate;
}

export interface NoticeCheck {
  /** Days between giving notice and the last day. */
  readonly daysGiven: number;
  /** How many days short of the notice period (0 when enough). */
  readonly shortBy: number;
  /** The last day of the lock-in, or null when there is none. */
  readonly lockInLastDay: LocalDate | null;
  /** True when they leave before the lock-in is over. */
  readonly inLockIn: boolean;
}

export function noticeCheck(input: NoticeCheckInput): NoticeCheck {
  const daysGiven = Math.max(0, diffDays(input.givenOn, input.leavingOn));
  const shortBy = Math.max(0, input.noticeDays - daysGiven);
  const lockInLastDay =
    input.lockInMonths > 0
      ? addDays(addMonthsClamped(input.joinDate, input.lockInMonths), -1)
      : null;
  return {
    daysGiven,
    shortBy,
    lockInLastDay,
    inLockIn: lockInLastDay !== null && input.leavingOn < lockInLastDay,
  };
}

/** Suggested charge for short notice: that many days of rent at monthly ÷ 30, half-up to rupees. */
export function shortNoticeCharge(monthlyRent: Paise, shortBy: number): Paise {
  return shortBy <= 0 ? ZERO : mulDivRoundToRupee(monthlyRent, shortBy, 30);
}

export interface SettlementInput {
  /** Deposit still held. */
  readonly held: Paise;
  /** Unpaid bills before any deductions. */
  readonly dues: Paise;
  readonly deductions: readonly Paise[];
}

export interface Settlement {
  readonly deductions: Paise;
  /** Dues + deductions. */
  readonly owed: Paise;
  /** Taken from the deposit to pay what is owed. */
  readonly fromDeposit: Paise;
  /** Given back to the tenant. */
  readonly refund: Paise;
  /** Still owed after the deposit is used up. */
  readonly stillOwed: Paise;
}

/** Deposit − dues − deductions. The deposit pays what is owed first; the rest is refunded. */
export function settle(input: SettlementInput): Settlement {
  const deductions = sum(input.deductions);
  const owed = (input.dues + deductions) as Paise;
  const fromDeposit = Math.min(input.held, owed) as Paise;
  return {
    deductions,
    owed,
    fromDeposit,
    refund: (input.held - fromDeposit) as Paise,
    stillOwed: (owed - fromDeposit) as Paise,
  };
}
