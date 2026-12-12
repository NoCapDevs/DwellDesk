export type PaymentMethod = 'upi' | 'cash' | 'deposit';

/** How a payment was made, in plain words. `deposit` = taken from the deposit at move-out (1.17). */
export function methodLabel(method: PaymentMethod, upiRef?: string | null): string {
  if (method === 'cash') return 'Cash';
  if (method === 'deposit') return 'From deposit';
  return upiRef ? `UPI ${upiRef}` : 'UPI';
}
