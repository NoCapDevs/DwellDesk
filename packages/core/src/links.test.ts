import { describe, expect, it } from 'vitest';
import { whatsappLink } from './links';

describe('whatsappLink', () => {
  it('uses digits only and encodes the message', () => {
    expect(whatsappLink('+919800000101', 'Hi Asha, ₹5,800 due')).toBe(
      'https://wa.me/919800000101?text=Hi%20Asha%2C%20%E2%82%B95%2C800%20due',
    );
  });
});
