/**
 * ID file checks (roadmap 1.8). Pure: works on bytes, no Node or browser APIs.
 * Detects the type from the first bytes, enforces the size limit and removes metadata
 * (EXIF, GPS, XMP, comments, text chunks) without touching the image data.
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

/**
 * Keeps every segment needed to decode (SOF, DHT, DQT, DRI, SOS + scan data, APP0 JFIF,
 * APP14 Adobe colour info) and drops APP1–APP13, APP15 and COM, wherever they appear.
 */
function stripJpeg(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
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
