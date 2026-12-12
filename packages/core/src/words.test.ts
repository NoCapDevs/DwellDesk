import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { paise } from './money';
import { numberInWordsIndian, rupeesInWords } from './words';

describe('numberInWordsIndian', () => {
  it.each([
    [0, 'Zero'],
    [7, 'Seven'],
    [15, 'Fifteen'],
    [40, 'Forty'],
    [99, 'Ninety-Nine'],
    [100, 'One Hundred'],
    [105, 'One Hundred Five'],
    [8500, 'Eight Thousand Five Hundred'],
    [12_200, 'Twelve Thousand Two Hundred'],
    [1_00_000, 'One Lakh'],
    [2_45_310, 'Two Lakh Forty-Five Thousand Three Hundred Ten'],
    [1_00_00_000, 'One Crore'],
    [12_34_56_789, 'Twelve Crore Thirty-Four Lakh Fifty-Six Thousand Seven Hundred Eighty-Nine'],
    [150_00_00_000, 'One Hundred Fifty Crore'],
  ])('%i → %s', (n, words) => {
    expect(numberInWordsIndian(n)).toBe(words);
  });

  it('refuses negatives and fractions', () => {
    expect(() => numberInWordsIndian(-1)).toThrow(RangeError);
    expect(() => numberInWordsIndian(1.5)).toThrow(RangeError);
  });

  it('never leaves double spaces or a stray "Zero"', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9_99_99_99_999 }), (n) => {
        const w = numberInWordsIndian(n);
        expect(w).not.toMatch(/ {2}|^ | $|Zero/);
      }),
    );
  });
});

describe('rupeesInWords', () => {
  it('whole rupees', () => {
    expect(rupeesInWords(paise(850000))).toBe('Rupees Eight Thousand Five Hundred only');
  });
  it('with paise', () => {
    expect(rupeesInWords(paise(1050))).toBe('Rupees Ten and Fifty Paise only');
    expect(rupeesInWords(paise(5))).toBe('Rupees Zero and Five Paise only');
  });
  it('refuses negatives', () => {
    expect(() => rupeesInWords(paise(-100))).toThrow(RangeError);
  });
});
