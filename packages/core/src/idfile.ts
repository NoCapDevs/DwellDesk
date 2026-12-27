/**
 * ID file checks (roadmap 1.8). Pure: works on bytes, no Node or browser APIs.
 * Detects the type from the first bytes, enforces the size limit and removes metadata
 * (EXIF, GPS, XMP, comments, text chunks) without touching the image data. Of a phone photo's EXIF
 * only the mark that says which way up it is stays, so it can be shown and printed upright.
 */
export const MAX_ID_FILE_BYTES = 5 * 1024 * 1024;

export type IdFileType = 'jpeg' | 'png' | 'pdf';

export const ID_CONTENT_TYPES: Record<IdFileType, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf',
};

export type SanitizeResult =
  | { ok: true; type: IdFileType; contentType: string; bytes: Uint8Array }
  | { ok: false; reason: 'empty' | 'too_large' | 'unsupported' | 'damaged' };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function detectIdFileType(bytes: Uint8Array): IdFileType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'jpeg';
  if (bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return 'png';
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  )
    return 'pdf';
  return null;
}

export function sanitizeIdFile(bytes: Uint8Array): SanitizeResult {
  if (bytes.length === 0) return { ok: false, reason: 'empty' };
  if (bytes.length > MAX_ID_FILE_BYTES) return { ok: false, reason: 'too_large' };
  const type = detectIdFileType(bytes);
  if (!type) return { ok: false, reason: 'unsupported' };
  const cleaned =
    type === 'jpeg' ? stripJpeg(bytes) : type === 'png' ? stripPng(bytes) : stripPdfCheck(bytes);
  if (!cleaned) return { ok: false, reason: 'damaged' };
  return { ok: true, type, contentType: ID_CONTENT_TYPES[type], bytes: cleaned };
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** 1–8, as EXIF numbers them; 1 is upright. Read from the first APP1 segment that says it. */
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** The orientation in an APP1 payload ("Exif\0\0" and a TIFF block), or null. */
function exifOrientation(p: Uint8Array): Orientation | null {
  if (p.length < 14 || String.fromCharCode(...p.subarray(0, 6)) !== 'Exif\0\0') return null;
  const t = p.subarray(6);
  const little = t[0] === 0x49 && t[1] === 0x49;
  if (!little && !(t[0] === 0x4d && t[1] === 0x4d)) return null;
  const u16 = (i: number) => (little ? t[i]! | (t[i + 1]! << 8) : (t[i]! << 8) | t[i + 1]!);
  const u32 = (i: number) =>
    little ? u16(i) + u16(i + 2) * 0x10000 : u16(i) * 0x10000 + u16(i + 2);
  const start = u32(4);
  if (start + 2 > t.length) return null;
  const count = u16(start);
  for (let n = 0; n < count; n++) {
    const at = start + 2 + n * 12;
    if (at + 12 > t.length) return null;
    if (u16(at) !== 0x0112) continue;
    const v = u16(at + 8);
    return v >= 1 && v <= 8 ? (v as Orientation) : null;
  }
  return null;
}

/** An APP1 segment with the orientation and nothing else. */
const orientationSegment = (o: Orientation): Uint8Array =>
  new Uint8Array([
    ...[0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00], // length 34, "Exif"
    ...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08], // big-endian TIFF, first list at 8
    ...[0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, o, 0x00, 0x00],
    ...[0x00, 0x00, 0x00, 0x00],
  ]);

/** Which way up a JPEG is. 1 when it doesn't say. */
export function jpegOrientation(b: Uint8Array): Orientation {
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) {
    const end = i + 2 + ((b[i + 2]! << 8) | b[i + 3]!);
    const o = b[i + 1] === 0xe1 ? exifOrientation(b.subarray(i + 4, end)) : null;
    if (o) return o;
    if (end <= i + 2) return 1;
    i = end;
  }
  return 1;
}

/**
 * Keeps every segment needed to decode (SOF, DHT, DQT, DRI, SOS + scan data, APP0 JFIF,
 * APP14 Adobe colour info) and drops APP1–APP13, APP15 and COM, wherever they appear. A photo that
 * isn't upright keeps its orientation, alone in a new APP1.
 */
function stripJpeg(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let turned = false;
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    let marker = b[i + 1];
    while (marker === 0xff) {
      i++; // fill bytes
      marker = b[i + 1];
    }
    if (marker === undefined) return null;
    if (marker === 0xd9) {
      parts.push(new Uint8Array([0xff, 0xd9]));
      return concat(parts);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(b.subarray(i, i + 2)); // standalone markers
      i += 2;
      continue;
    }
    if (i + 4 > b.length) return null;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (len < 2 || i + 2 + len > b.length) return null;
    const end = i + 2 + len;
    const drop = (marker >= 0xe1 && marker <= 0xed) || marker === 0xef || marker === 0xfe;
    if (!drop) parts.push(b.subarray(i, end));
    else if (marker === 0xe1 && !turned) {
      const o = exifOrientation(b.subarray(i + 4, end));
      if (o && o !== 1) {
        parts.push(orientationSegment(o));
        turned = true;
      }
    }
    i = end;
    if (marker === 0xda) {
      // Entropy-coded data runs until a marker that is not stuffing (FF00) or a restart (FFD0-D7).
      let j = i;
      while (j < b.length) {
        if (b[j] === 0xff) {
          const n = b[j + 1];
          if (n === undefined) return null;
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      if (j >= b.length) return null;
      parts.push(b.subarray(i, j));
      i = j;
    }
  }
  return null; // no end-of-image marker
}

const PNG_KEEP = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'sBIT',
  'pHYs',
  'bKGD',
]);

/** Keeps only chunks needed to show the image; drops tEXt, zTXt, iTXt, eXIf, tIME and the rest. */
function stripPng(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
    const end = i + 12 + len;
    if (end > b.length) return null;
    const type = String.fromCharCode(b[i + 4]!, b[i + 5]!, b[i + 6]!, b[i + 7]!);
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') return concat(parts);
  }
  return null;
}

/** PDFs are stored as checked: the header is right and it ends with an end-of-file marker. */
function stripPdfCheck(b: Uint8Array): Uint8Array | null {
  const tail = String.fromCharCode(...b.subarray(Math.max(0, b.length - 1024)));
  return tail.includes('%%EOF') ? b : null;
}
