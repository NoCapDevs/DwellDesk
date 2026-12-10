import { describe, expect, it } from 'vitest';
import { localDate as d } from './dates';
import { formatDate, formatINR, formatPhone, normalizeIndianPhone, PhoneError } from './format';
import { paise, rupees } from './money';

describe('formatINR', () => {
  it('uses Indian grouping', () => {
    expect(formatINR(rupees(110500))).toBe('₹1,10,500');
    expect(formatINR(rupees(12345678))).toBe('₹1,23,45,678');
    expect(formatINR(rupees(999))).toBe('₹999');
    expect(formatINR(rupees(0))).toBe('₹0');
  });
  it('shows paise only when present, and negatives', () => {
    expect(formatINR(paise(1050))).toBe('₹10.50');
    expect(formatINR(paise(1005))).toBe('₹10.05');
    expect(formatINR(rupees(-2500))).toBe('−₹2,500');
  });
});

describe('formatDate', () => {
  it('formats "5 Jan"', () => {
    expect(formatDate(d('2027-01-05'))).toBe('5 Jan');
    expect(formatDate(d('2027-12-25'), true)).toBe('25 Dec 2027');
  });
});

describe('phone', () => {
  it('normalizes common Indian inputs', () => {
    expect(normalizeIndianPhone('98765 43210')).toBe('+919876543210');
    expect(normalizeIndianPhone('+91-98765-43210')).toBe('+919876543210');
    expect(normalizeIndianPhone('09876543210')).toBe('+919876543210');
    expect(normalizeIndianPhone('919876543210')).toBe('+919876543210');
  });
  it('rejects non-mobile numbers', () => {
    expect(() => normalizeIndianPhone('12345')).toThrow(PhoneError);
    expect(() => normalizeIndianPhone('5876543210')).toThrow(PhoneError);
  });
  it('formats +91 98765 43210', () => {
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210');
  });
});
