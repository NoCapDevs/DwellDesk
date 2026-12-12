import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { paiseToRupeesText, toCsv } from './csv';
import { paise } from './money';

describe('toCsv', () => {
  it('writes a header and rows with CRLF', () => {
    expect(
      toCsv(
        ['Name', 'Rent'],
        [
          ['Asha', 9000],
          ['Ravi', null],
        ],
      ),
    ).toBe('Name,Rent\r\nAsha,9000\r\nRavi,\r\n');
  });

  it('quotes commas, quotes and new lines', () => {
    expect(toCsv(['a'], [['Rao, Asha'], ['say "hi"'], ['two\nlines']])).toBe(
      'a\r\n"Rao, Asha"\r\n"say ""hi"""\r\n"two\nlines"\r\n',
    );
  });

  it('stops text from running as a formula', () => {
    expect(toCsv(['a'], [['=HYPERLINK("x")'], ['+1'], ['-2'], ['@SUM(A1)'], ['\tx']])).toBe(
      'a\r\n"\'=HYPERLINK(""x"")"\r\n\'+1\r\n\'-2\r\n\'@SUM(A1)\r\n\'\tx\r\n',
    );
    // Numbers are left alone.
    expect(toCsv(['a'], [[-250]])).toBe('a\r\n-250\r\n');
  });

  it('never lets a text cell start with a formula character', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const out = toCsv(['h'], [[s]]).slice(3, -2);
        const body = out.startsWith('"') ? out.slice(1) : out;
        expect(/^[=+\-@\t\r]/.test(body)).toBe(false);
      }),
    );
  });
});

describe('paiseToRupeesText', () => {
  it('formats exactly', () => {
    expect(paiseToRupeesText(paise(850000))).toBe('8500.00');
    expect(paiseToRupeesText(paise(5))).toBe('0.05');
    expect(paiseToRupeesText(paise(-12345))).toBe('-123.45');
    expect(paiseToRupeesText(paise(0))).toBe('0.00');
  });
});
