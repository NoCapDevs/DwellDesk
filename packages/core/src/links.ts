import type { Paise } from './money';

/** "9000.00" — UPI wants rupees with two decimals. */
function rupeeString(amount: Paise): string {
  return `${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, '0')}`;
}

/**
 * UPI intent link to the owner's UPI ID (techstack: Phase 1 payments). Opens the tenant's
 * UPI app with the amount filled in; DwellDesk never holds the money.
 */
export function upiPayLink(input: {
  upiId: string;
  payee: string;
  amount: Paise;
  note: string;
}): string {
  if (!Number.isInteger(input.amount) || input.amount <= 0)
    throw new RangeError('Amount must be positive paise');
  const q = new URLSearchParams({
    pa: input.upiId,
    pn: input.payee.slice(0, 50),
    am: rupeeString(input.amount),
    // Some UPI apps reject symbols in the note: letters, digits and spaces only.
    tn: input.note
      .replace(/[^A-Za-z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 50),
    cu: 'INR',
  });
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
}

/** wa.me link with a prefilled message. `phone` is E.164 (+91…). */
export function whatsappLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
