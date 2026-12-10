/** Indian display formats. UI edge only — never feed these strings back into logic. */
import { toParts, type LocalDate } from './dates';
import type { Paise } from './money';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 110500 → "1,10,500" (Indian digit grouping). */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/** 11050000 paise → "₹1,10,500"; shows paise only when non-zero: "₹10.50". */
export function formatINR(amount: Paise): string {
  const sign = amount < 0 ? '−' : '';
  const abs = Math.abs(amount);
  const whole = groupIndian(String(Math.floor(abs / 100)));
  const fraction = abs % 100;
  return `${sign}₹${whole}${fraction === 0 ? '' : `.${String(fraction).padStart(2, '0')}`}`;
}

/** "5 Jan"; with `withYear` → "5 Jan 2027". */
export function formatDate(date: LocalDate, withYear = false): string {
  const { year, month, day } = toParts(date);
  return `${day} ${MONTHS[month - 1]}${withYear ? ` ${year}` : ''}`;
}

export class PhoneError extends Error {
  override readonly name = 'PhoneError';
}

/** Accepts "98765 43210", "+91-98765-43210", "09876543210" → "+919876543210" (E.164). */
export function normalizeIndianPhone(input: string): string {
  let digits = input.replace(/[^\d]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) throw new PhoneError('Enter a 10-digit Indian mobile number');
  return `+91${digits}`;
}

/** "+919876543210" → "+91 98765 43210". */
export function formatPhone(e164: string): string {
  const national = normalizeIndianPhone(e164).slice(3);
  return `+91 ${national.slice(0, 5)} ${national.slice(5)}`;
}
