/**
 * Money is always integer paise. Never a float, never rupees-with-decimals.
 * Format to rupees only at the UI edge (see `format.ts`).
 */
declare const paiseBrand: unique symbol;
export type Paise = number & { readonly [paiseBrand]: 'Paise' };

export const PAISE_PER_RUPEE = 100;

export class MoneyError extends Error {
  override readonly name = 'MoneyError';
}

/** Wrap an integer number of paise. Throws on fractions, NaN or unsafe integers. */
export function paise(value: number): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`Paise must be a safe integer, got ${String(value)}`);
  }
  return value as Paise;
}

/** Whole rupees → paise. Only accepts integers so no decimal rupee amounts sneak in. */
export function rupees(value: number): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`Rupees must be a whole number, got ${String(value)}`);
  }
  return paise(value * PAISE_PER_RUPEE);
}

export const ZERO = 0 as Paise;

export function add(...values: readonly Paise[]): Paise {
  let total = 0;
  for (const v of values) total += v;
  return paise(total);
}

export function sub(a: Paise, b: Paise): Paise {
  return paise(a - b);
}

export function sum(values: readonly Paise[]): Paise {
  return add(...values);
}

export function min(a: Paise, b: Paise): Paise {
  return (a < b ? a : b) as Paise;
}

export function max(a: Paise, b: Paise): Paise {
  return (a > b ? a : b) as Paise;
}

export function isNegative(value: Paise): boolean {
  return value < 0;
}

/**
 * Exact `amount × numerator ÷ denominator`, rounded half-up (away from zero for negatives)
 * to whole rupees. This is the only place rounding happens: at line level.
 *
 * Uses BigInt so the intermediate product can never lose precision.
 */
export function mulDivRoundToRupee(amount: Paise, numerator: number, denominator: number): Paise {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) {
    throw new MoneyError('Numerator and denominator must be integers');
  }
  if (denominator <= 0) throw new MoneyError('Denominator must be positive');

  const negative = amount < 0 !== numerator < 0 && amount !== 0 && numerator !== 0;
  const n = BigInt(Math.abs(amount)) * BigInt(Math.abs(numerator));
  const d = BigInt(denominator) * 100n;
  // Round half-up on the absolute value: floor((2n + d) / 2d) whole rupees.
  const wholeRupees = (2n * n + d) / (2n * d);
  const result = Number(wholeRupees * 100n);
  return paise(negative ? -result : result);
}

/** Round an exact paise amount half-up to whole rupees. */
export function roundToRupee(amount: Paise): Paise {
  return mulDivRoundToRupee(amount, 1, 1);
}

/**
 * Parse an amount typed in rupees ("9,000", "₹ 9000.50") into paise without floats.
 * Returns null for anything else (letters, more than 2 decimals, over ₹1 crore).
 */
export function parseRupeesInput(input: string): Paise | null {
  const s = input.replace(/[,\s₹]/g, '');
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const whole = Number(m[1]);
  const fraction = Number((m[2] ?? '').padEnd(2, '0'));
  const value = whole * 100 + fraction;
  return value > 0 && value <= 1_00_00_000_00 ? (value as Paise) : null;
}
