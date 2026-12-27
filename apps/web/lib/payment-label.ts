export type PaymentMethod = 'upi' | 'cash' | 'deposit';

/**
 * How a payment was made, in plain words. `upi` in the database means online. `deposit` = taken from
 * the deposit at move-out (1.17).
 */
export function methodLabel(method: PaymentMethod): string {
  if (method === 'cash') return 'Cash';
  if (method === 'deposit') return 'From deposit';
  return 'Online';
}
