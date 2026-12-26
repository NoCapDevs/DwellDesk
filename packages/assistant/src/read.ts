import { parseRupeesInput, type Paise } from '@dwelldesk/core';

/** One piece of a typed message. */
export type Chunk =
  | { kind: 'word'; text: string }
  /** `sure`: written as money (₹, rs, 6k, 6,000), so it can't be a room number. */
  /** `parts`: "204,205" is money or two rooms; the matcher checks. */
  | { kind: 'number'; text: string; amount: Paise | null; sure: boolean; parts: string[] }
  /** Can't be read safely, such as "-6000", "10/12" or "6000+500". */
  | { kind: 'bad' };

const DEVANAGARI_ZERO = 0x0966;
const AMOUNT =
  /^(₹|rs\.?|inr)?(\d{1,3}(?:,\d{2,3})*,\d{3}|\d+)(?:\.(\d{1,3}))?(k)?(?:\/-|₹|rs|rupees|rupaye)?$/;
const CURRENCY = new Set(['₹', 'rs', 'inr', 'rupees', 'rupaye']);

/** Small letters, plain digits, no invisible characters or apostrophes. */
export function tidy(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.codePointAt(0)! - DEVANAGARI_ZERO))
    .replace(/[\u200b-\u200f\u2060\ufe0e\ufe0f'’‘]/g, '');
}

/** Letters and digits as separate runs, so "A-101", "a101" and "A 101" are the same room. */
export function roomKey(text: string): string {
  return (tidy(text).match(/\d+|[\p{L}\p{M}]+/gu) ?? []).join(' ');
}

function readNumber(raw: string): Chunk | null {
  const m = AMOUNT.exec(raw);
  if (!m) return null;
  const [, before, digits = '', decimals = '', k] = m;
  const text = digits.replace(/,/g, '');
  const sure = raw !== text;
  let amount: Paise | null = null;
  // Whole rupees only, by moving digits rather than multiplying: 1.5k is 1500.
  if (k && !digits.includes(',')) amount = parseRupeesInput(text + decimals.padEnd(3, '0'));
  else if (!k && /^0{0,2}$/.test(decimals)) amount = parseRupeesInput(text);
  if (/^0/.test(text) && !k) amount = null;
  return {
    kind: 'number',
    text: before || k || decimals ? raw : text,
    amount,
    sure,
    parts: digits.split(','),
  };
}

/** Splits a message into words and numbers. `asks` is true when it has a question mark. */
export function readChunks(message: string): { chunks: Chunk[]; asks: boolean } {
  const text = tidy(message);
  const chunks: Chunk[] = [];
  const push = (raw: string) => {
    const number = readNumber(raw);
    if (number) {
      chunks.push(number);
    } else if (/^[-+−–—]\d/.test(raw) || /\d[^\p{L}\p{M}\p{N}]+\d/u.test(raw)) {
      // A room such as "1-01" is still tried by its parts; anything else here is unsafe.
      const parts = /^\d+-\d+$/.test(raw) ? raw.split('-') : [];
      if (parts.length === 2) chunks.push({ kind: 'word', text: parts.join(' ') });
      else chunks.push({ kind: 'bad' });
    } else if (/[❌✖✗✘👎🚫]/u.test(raw)) {
      chunks.push({ kind: 'bad' });
    } else {
      for (const part of raw.split(/[^\p{L}\p{M}\p{N}₹]+/u).filter(Boolean)) {
        chunks.push(readNumber(part) ?? { kind: 'word', text: part });
      }
    }
  };
  for (const raw of text.split(/\s+/)) {
    const bare = raw.replace(/^["“(*_~[{.,:;!?#]+/u, '').replace(/["”)*_~\]}.,:;!?#|]+$/u, '');
    if (bare) push(bare);
  }

  // "rs 6000" and "6000 rs" in two pieces.
  const joined: Chunk[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]!;
    const next = chunks[i + 1];
    const last = joined.at(-1);
    if (c.kind === 'word' && CURRENCY.has(c.text)) {
      if (last?.kind === 'number') joined[joined.length - 1] = { ...last, sure: true };
      else if (next?.kind === 'number') {
        joined.push({ ...next, sure: true });
        i++;
      } else joined.push(c);
    } else joined.push(c);
  }
  return { chunks: joined, asks: /[?？]/.test(text) };
}

/** At most one wrong, missing, extra or swapped letter. The first letter must be right. */
export function oneLetterOff(a: string, b: string): boolean {
  const x = [...a];
  const y = [...b];
  if (a === b || x[0] !== y[0] || Math.abs(x.length - y.length) > 1) return false;
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  const rest = (s: string[], from: number) => s.slice(from).join('');
  if (x.length > y.length) return rest(x, i + 1) === rest(y, i);
  if (x.length < y.length) return rest(x, i) === rest(y, i + 1);
  return (
    rest(x, i + 1) === rest(y, i + 1) ||
    (x[i] === y[i + 1] && x[i + 1] === y[i] && rest(x, i + 2) === rest(y, i + 2))
  );
}
