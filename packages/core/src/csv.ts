import type { Paise } from './money';

export type CsvCell = string | number | null | undefined;

// Cells a spreadsheet app might run as a formula (CSV injection).
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(v: CsvCell): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV (CRLF line ends), with text cells guarded against formulas. */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Paise as plain rupees with 2 decimals ("8500.00"), exact (no float maths). */
export function paiseToRupeesText(p: Paise): string {
  const n = Math.abs(p);
  const whole = Math.floor(n / 100);
  const frac = String(n % 100).padStart(2, '0');
  return `${p < 0 ? '-' : ''}${whole}.${frac}`;
}
