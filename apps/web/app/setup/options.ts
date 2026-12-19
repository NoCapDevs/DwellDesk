/** Setup step 2 choices (V4 prototype). Values are what the form posts. */

export const PG_TYPES = [
  { value: 'boys', label: 'Boys’ PG' },
  { value: 'girls', label: 'Girls’ PG' },
  { value: 'coliving', label: 'Co-living' },
  { value: 'hostel', label: 'Hostel' },
] as const;
export type PgType = (typeof PG_TYPES)[number]['value'];

export const DUE_DAYS = [1, 5, 10] as const;
export const DEPOSITS = [
  { value: 0, label: 'None' },
  { value: 1, label: '1 month’s rent' },
  { value: 2, label: '2 months’ rent' },
] as const;
export const NOTICES = [15, 30, 60] as const;
export const LOCK_INS = [0, 3, 6, 11] as const;

export interface LateFee {
  kind: 'none' | 'flat' | 'per_day';
  /** paise */
  amount: number;
  graceDays: number;
}
export const LATE_FEES: readonly LateFee[] = [
  { kind: 'none', amount: 0, graceDays: 0 },
  { kind: 'per_day', amount: 10000, graceDays: 5 },
  { kind: 'flat', amount: 50000, graceDays: 0 },
];

export const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

export const lateFeeKey = (f: LateFee) => `${f.kind}:${f.amount}:${f.graceDays}`;

export function lateFeeLabel(f: LateFee): string {
  const rupees = `₹${(f.amount / 100).toLocaleString('en-IN')}`;
  if (f.kind === 'none') return 'None';
  if (f.kind === 'flat')
    return f.graceDays ? `${rupees} flat after ${f.graceDays} days` : `${rupees} flat`;
  return `${rupees} a day after ${f.graceDays} days`;
}

export const monthsLabel = (n: number) => (n === 0 ? 'None' : `${n} month${n === 1 ? '' : 's'}`);
export const daysLabel = (n: number) => `${n} days`;

export const SETUP_STEPS = ['Your PG', 'Rent rules', 'Rooms', 'Wardens', 'Go live'] as const;
export const SETUP_TITLES = [
  'Tell us about your PG',
  'How you charge rent',
  'Floors, rooms and rent',
  'Who runs the PG day to day?',
  'Ready to go live',
] as const;
