import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  encodeQr,
  qrDataCapacity,
  qrErrorCorrection,
  qrFormatBits,
  qrSvgPath,
  qrVersionBits,
  type QrCode,
} from './qr';

// Reference values from ISO/IEC 18004 and its widely used worked examples.

describe('Reed–Solomon', () => {
  it('matches the HELLO WORLD 1-M example', () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(qrErrorCorrection(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
});

describe('format and version bits', () => {
  it('level M, masks 0–7', () => {
    const table = [
      '101010000010010',
      '101000100100101',
      '101111001111100',
      '101101101001011',
      '100010111111001',
      '100000011001110',
      '100111110010111',
      '100101010100000',
    ];
    table.forEach((bits, mask) =>
      expect(qrFormatBits(mask).toString(2).padStart(15, '0')).toBe(bits),
    );
  });
  it('version 7', () => {
    expect(qrVersionBits(7).toString(2).padStart(18, '0')).toBe('000111110010010100');
  });
});

describe('capacity at level M', () => {
  it('versions 1–10', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(qrDataCapacity)).toEqual([
      16, 28, 44, 64, 86, 108, 124, 154, 182, 216,
    ]);
  });
});

// ---------------------------------------------------------------------------
// An independent reader: function patterns, format bits, zigzag, unmask, deinterleave, parse.
// ---------------------------------------------------------------------------

const EC: Record<number, [number, number, number, number]> = {
  1: [10, 1, 16, 0],
  2: [16, 1, 28, 0],
  3: [26, 1, 44, 0],
  4: [18, 2, 32, 0],
  5: [24, 2, 43, 0],
  6: [16, 4, 27, 0],
  7: [18, 4, 31, 0],
  8: [22, 2, 38, 2],
  9: [22, 3, 36, 2],
  10: [26, 4, 43, 1],
};
const ALIGN: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function isFunction(v: number, size: number, x: number, y: number): boolean {
  if (x === 6 || y === 6) return true;
  if ((x < 9 && y < 9) || (x >= size - 8 && y < 9) || (x < 9 && y >= size - 8)) return true;
  if (v >= 7 && ((x >= size - 11 && y < 6) || (y >= size - 11 && x < 6))) return true;
  const p = ALIGN[v]!;
  for (const ay of p)
    for (const ax of p) {
      const corner =
        (ax === 6 && ay === 6) || (ax === 6 && ay === p.at(-1)) || (ay === 6 && ax === p.at(-1));
      if (!corner && Math.abs(x - ax) <= 2 && Math.abs(y - ay) <= 2) return true;
    }
  return false;
}

function read(code: QrCode): string {
  const { modules: m, size } = code;
  const v = (size - 17) / 4;
  // Format bits, first copy (around the top-left finder), most significant bit first.
  const coords: [number, number][] = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8],
    [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ]; // prettier-ignore
  const format = coords.reduce((a, [x, y]) => (a << 1) | (m[y]![x] ? 1 : 0), 0) ^ 0x5412;
  expect(format >>> 13).toBe(0); // level M
  const mask = (format >>> 10) & 7;
  // Second copy agrees.
  const second: [number, number][] = [
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => [8, size - 1 - i] as [number, number]),
    ...[7, 6, 5, 4, 3, 2, 1, 0].map((i) => [size - 1 - i, 8] as [number, number]),
  ];
  const format2 = second.reduce((a, [x, y]) => (a << 1) | (m[y]![x] ? 1 : 0), 0) ^ 0x5412;
  expect(format2).toBe(format);
  expect(m[size - 8]![8]).toBe(true);

  const bits: number[] = [];
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let k = 0; k < size; k++) {
      const y = upward ? size - 1 - k : k;
      for (const x of [right, right - 1]) {
        if (isFunction(v, size, x, y)) continue;
        bits.push((m[y]![x] ? 1 : 0) ^ (MASKS[mask]!(x, y) ? 1 : 0));
      }
    }
    upward = !upward;
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  const [ecLen, short, per, long] = EC[v]!;
  const n = short + long;
  const blocks: number[][] = Array.from({ length: n }, () => []);
  let k = 0;
  for (let i = 0; i < per + 1; i++)
    for (let b = 0; b < n; b++) if (i < per || b >= short) blocks[b]!.push(bytes[k++]!);
  const ecs: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < ecLen; i++) for (let b = 0; b < n; b++) ecs[b]!.push(bytes[k++]!);
  blocks.forEach((d, b) => expect(qrErrorCorrection(d, ecLen)).toEqual(ecs[b]));

  const data = blocks.flat();
  const stream = data.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (b >>> i) & 1));
  const take = (len: number, at: number) =>
    stream.slice(at, at + len).reduce((a, b) => (a << 1) | b, 0);
  expect(take(4, 0)).toBe(0b0100);
  const countBits = v < 10 ? 8 : 16;
  const len = take(countBits, 4);
  const out: number[] = [];
  for (let i = 0; i < len; i++) out.push(take(8, 4 + countBits + i * 8));
  return new TextDecoder().decode(new Uint8Array(out));
}

describe('encodeQr', () => {
  it('a desk link reads back', () => {
    const url = 'https://dwelldesk.in/e/Ab3_x-Zq9LmN0pQrStUvWx';
    const code = encodeQr(url);
    expect(code.version).toBe(4);
    expect(code.size).toBe(33);
    expect(read(code)).toBe(url);
  });

  it('finders and timing are where scanners look', () => {
    const { modules: m, size } = encodeQr('HELLO');
    const finderRow = [true, true, true, true, true, true, true, false];
    expect(m[0]!.slice(0, 8)).toEqual(finderRow);
    expect(m[0]!.slice(size - 8).reverse()).toEqual(finderRow);
    expect(m[size - 1]!.slice(0, 8)).toEqual(finderRow);
    for (let i = 8; i < size - 8; i++) {
      expect(m[6]![i]).toBe(i % 2 === 0);
      expect(m[i]![6]).toBe(i % 2 === 0);
    }
  });

  it('picks the smallest version', () => {
    expect(encodeQr('x'.repeat(14)).version).toBe(1);
    expect(encodeQr('x'.repeat(15)).version).toBe(2);
    expect(encodeQr('x'.repeat(62)).version).toBe(4);
    expect(encodeQr('x'.repeat(63)).version).toBe(5);
    expect(encodeQr('x'.repeat(213)).version).toBe(10);
    expect(() => encodeQr('x'.repeat(214))).toThrow(RangeError);
  });

  it('any text up to 200 characters reads back, every version', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 120 }), (s) => {
        const code = encodeQr(s);
        expect(read(code)).toBe(s);
      }),
      { numRuns: 120 },
    );
    for (const n of [20, 40, 70, 100, 120, 150, 180, 210]) {
      const s = 'a1-'.repeat(Math.ceil(n / 3)).slice(0, n);
      expect(read(encodeQr(s))).toBe(s);
    }
  });

  it('draws one square per dark module', () => {
    const code = encodeQr('hi');
    const dark = code.modules.flat().filter(Boolean).length;
    expect(qrSvgPath(code).split('M').length - 1).toBe(dark);
  });
});
