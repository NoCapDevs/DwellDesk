import { describe, expect, it } from 'vitest';
import type { Paise } from './money';
import { upiPayLink, whatsappLink } from './links';

describe('upiPayLink', () => {
  it('fills the owner UPI ID, name, amount in rupees and a note', () => {
    const link = upiPayLink({
      upiId: 'sunrise@okhdfc',
      payee: 'Sunrise PG',
      amount: 580050 as Paise,
      note: 'Rent Room 101 A',
    });
    expect(link).toBe(
      'upi://pay?pa=sunrise%40okhdfc&pn=Sunrise%20PG&am=5800.50&tn=Rent%20Room%20101%20A&cu=INR',
    );
  });
  it('strips symbols from the note', () => {
    expect(
      upiPayLink({
        upiId: 'a@b',
        payee: 'X',
        amount: 100 as Paise,
        note: 'Rent Asha · Room 101/A',
      }),
    ).toContain('tn=Rent%20Asha%20Room%20101%20A');
  });
  it('whole rupees keep two decimals', () => {
    expect(upiPayLink({ upiId: 'a@b', payee: 'X', amount: 900000 as Paise, note: 'n' })).toContain(
      'am=9000.00',
    );
  });
  it('refuses zero or fractional paise', () => {
    expect(() => upiPayLink({ upiId: 'a@b', payee: 'X', amount: 0 as Paise, note: '' })).toThrow(
      RangeError,
    );
    expect(() => upiPayLink({ upiId: 'a@b', payee: 'X', amount: 1.5 as Paise, note: '' })).toThrow(
      RangeError,
    );
  });
});

describe('whatsappLink', () => {
  it('uses digits only and encodes the message', () => {
    expect(whatsappLink('+919800000101', 'Hi Asha, ₹5,800 due')).toBe(
      'https://wa.me/919800000101?text=Hi%20Asha%2C%20%E2%82%B95%2C800%20due',
    );
  });
});
