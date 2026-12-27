import { describe, expect, it } from 'vitest';
import { detectIdFileType, jpegOrientation, MAX_ID_FILE_BYTES, sanitizeIdFile } from './idfile';

const seg = (marker: number, payload: number[]) => [
  0xff,
  marker,
  (payload.length + 2) >> 8,
  (payload.length + 2) & 0xff,
  ...payload,
];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** A minimal JPEG-shaped byte stream: enough structure for the segment walker. */
function jpeg(extra: number[][] = []): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8,
    ...seg(0xe0, ascii('JFIF\0')),
    ...extra.flat(),
    ...seg(0xdb, [0, 1, 2, 3]),
    ...seg(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]),
    ...seg(0xda, [1, 1, 0, 0, 0x3f, 0]),
    0x12,
    0xff,
    0x00,
    0x34,
    0xff,
    0xd0,
    0x56, // scan data with stuffing and a restart marker
    0xff,
    0xd9,
  ]);
}

function chunk(type: string, data: number[]): number[] {
  const len = data.length;
  return [
    len >>> 24,
    (len >> 16) & 0xff,
    (len >> 8) & 0xff,
    len & 0xff,
    ...ascii(type),
    ...data,
    0,
    0,
    0,
    0,
  ];
}
function png(extra: number[][] = []): Uint8Array {
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]),
    ...extra.flat(),
    ...chunk('IDAT', [1, 2, 3]),
    ...chunk('IEND', []),
  ]);
}
const has = (hay: Uint8Array, needle: string) => Buffer.from(hay).includes(Buffer.from(needle));

describe('detectIdFileType', () => {
  it('reads the first bytes, not the name', () => {
    expect(detectIdFileType(jpeg())).toBe('jpeg');
    expect(detectIdFileType(png())).toBe('png');
    expect(detectIdFileType(new Uint8Array(ascii('%PDF-1.7')))).toBe('pdf');
    expect(detectIdFileType(new Uint8Array(ascii('<html>')))).toBeNull();
  });
});

describe('sanitizeIdFile', () => {
  it('removes EXIF/GPS, XMP and comments from a JPEG and keeps the image data', () => {
    const exif = seg(0xe1, ascii('Exif\0\0GPS 12.9716N 77.5946E'));
    const xmp = seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/ secret'));
    const comment = seg(0xfe, ascii('taken at home'));
    const r = sanitizeIdFile(jpeg([exif, xmp, comment]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contentType).toBe('image/jpeg');
    expect(has(r.bytes, 'GPS')).toBe(false);
    expect(has(r.bytes, 'secret')).toBe(false);
    expect(has(r.bytes, 'home')).toBe(false);
    expect(r.bytes).toEqual(jpeg()); // exactly the image without the metadata
  });

  it('removes text, time and EXIF chunks from a PNG', () => {
    const r = sanitizeIdFile(
      png([
        chunk('tEXt', ascii('Author\0Asha')),
        chunk('eXIf', ascii('GPS')),
        chunk('tIME', [7, 234, 12, 1, 0, 0, 0]),
      ]),
    );
    expect(r.ok && r.bytes).toEqual(png());
  });

  it('accepts a complete PDF as it is', () => {
    const pdf = new Uint8Array(ascii('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n'));
    const r = sanitizeIdFile(pdf);
    expect(r.ok && r.contentType).toBe('application/pdf');
  });

  it('refuses empty, too large, other and damaged files', () => {
    expect(sanitizeIdFile(new Uint8Array())).toEqual({ ok: false, reason: 'empty' });
    const big = new Uint8Array(MAX_ID_FILE_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(sanitizeIdFile(big)).toEqual({ ok: false, reason: 'too_large' });
    expect(sanitizeIdFile(new Uint8Array(ascii('GIF89a')))).toEqual({
      ok: false,
      reason: 'unsupported',
    });
    expect(sanitizeIdFile(jpeg().subarray(0, 30))).toEqual({ ok: false, reason: 'damaged' });
    expect(sanitizeIdFile(png().subarray(0, 40))).toEqual({ ok: false, reason: 'damaged' });
    expect(sanitizeIdFile(new Uint8Array(ascii('%PDF-1.4 no end')))).toEqual({
      ok: false,
      reason: 'damaged',
    });
  });

  it('keeps fill bytes and standalone markers out of the way', () => {
    // 0xFF fill before a marker, and a TEM (FF01) standalone marker between segments.
    const r = sanitizeIdFile(jpeg([[0xff, 0xff], [0xff, 0x01], seg(0xe1, ascii('Exif\0GPS'))]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(has(r.bytes, 'GPS')).toBe(false);
    expect(Buffer.from(r.bytes).includes(Buffer.from([0xff, 0x01]))).toBe(true);
    expect([...r.bytes.slice(-2)]).toEqual([0xff, 0xd9]);
  });

  it('refuses a JPEG with no end-of-image marker', () => {
    const noEnd = new Uint8Array([0xff, 0xd8, ...seg(0xe0, ascii('JFIF\0'))]);
    expect(sanitizeIdFile(noEnd)).toEqual({ ok: false, reason: 'damaged' });
    const cutMarker = new Uint8Array([0xff, 0xd8, ...seg(0xe0, ascii('JFIF\0')), 0xff]);
    expect(sanitizeIdFile(cutMarker)).toEqual({ ok: false, reason: 'damaged' });
  });

  it('refuses a JPEG segment that claims to run past the end', () => {
    const bad = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2]);
    expect(sanitizeIdFile(bad)).toEqual({ ok: false, reason: 'damaged' });
  });
});

describe('phone photos', () => {
  /** EXIF as a phone writes it: maker name, orientation, and a GPS pointer. */
  const exif = (orientation: number, little: boolean) => {
    const n = (v: number, size: number) => {
      const b = Array.from({ length: size }, (_, i) => (v >>> (8 * (size - 1 - i))) & 0xff);
      return little ? b.reverse() : b;
    };
    const entry = (tag: number, type: number, value: number[]) => [
      ...n(tag, 2),
      ...n(type, 2),
      ...n(1, 4),
      ...value,
    ];
    return seg(0xe1, [
      ...ascii('Exif\0\0'),
      ...ascii(little ? 'II' : 'MM'),
      ...n(42, 2),
      ...n(8, 4),
      ...n(3, 2),
      ...entry(0x010f, 2, ascii('GPS!')),
      ...entry(0x0112, 3, [...n(orientation, 2), 0, 0]),
      ...entry(0x8825, 4, n(50, 4)),
      ...n(0, 4),
    ]);
  };

  it.each([true, false])('keep which way up they are and nothing else (little: %s)', (little) => {
    const r = sanitizeIdFile(jpeg([exif(6, little)]));
    if (!r.ok) throw new Error(r.reason);
    expect(jpegOrientation(r.bytes)).toBe(6);
    expect(String.fromCharCode(...r.bytes)).not.toContain('GPS!');
    // Cleaning it again changes nothing.
    const again = sanitizeIdFile(r.bytes);
    expect(again.ok && [...again.bytes]).toEqual([...r.bytes]);
  });

  it('that are upright, or say something else, keep nothing', () => {
    for (const o of [1, 0, 9]) {
      const r = sanitizeIdFile(jpeg([exif(o, true)]));
      expect(r.ok && [...r.bytes]).toEqual([...jpeg()]);
      expect(r.ok && jpegOrientation(r.bytes)).toBe(1);
    }
  });

  it('with broken EXIF are still cleaned', () => {
    const cutShort = seg(0xe1, [...ascii('Exif\0\0MM'), 0, 42, 0, 0, 0, 200]);
    const r = sanitizeIdFile(jpeg([cutShort, seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/'))]));
    expect(r.ok && [...r.bytes]).toEqual([...jpeg()]);
  });
});
