import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import '@/lib/regenerator-shim';
import fontkit from '@pdf-lib/fontkit';
import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib';
import { formatDate, formatINR, formatPhone, jpegOrientation } from '@dwelldesk/core';
import { idTypeLabel } from '@/lib/joining';
import type { TenantDetails } from '@/lib/tenant-details';

/**
 * One resident's details and documents as a PDF: A4 upright, 20 mm margins. Made on request and
 * never stored. Spec: docs/specs/2026-12-27-rent-proof/spec.md
 */
const MM = 72 / 25.4;
const PAGE = { w: 210 * MM, h: 297 * MM };
const MARGIN = 20 * MM;
const WIDTH = PAGE.w - 2 * MARGIN;
const HEIGHT = PAGE.h - 2 * MARGIN;
/** Photos aren't enlarged past this many dots an inch: below it they look blurred. */
const MIN_DPI = 150;
const LABEL = 28;
const GAP = 20;
/** Pictures bigger than this need too much memory to unpack. */
const MAX_PIXELS = 50_000_000;
const INK = rgb(0.09, 0.09, 0.11);
const MUTED = rgb(0.4, 0.38, 0.35);

export interface PdfFile {
  type: string;
  contentType: string | null;
  /** Null: the file couldn't be read. */
  bytes: Uint8Array | null;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  devanagari: PDFFont;
  has: { latin: Set<number>; devanagari: Set<number> };
}

const font = (name: string) => readFile(join(process.cwd(), 'assets', 'fonts', `${name}.ttf`));

async function loadFonts(pdf: PDFDocument): Promise<Fonts> {
  pdf.registerFontkit(fontkit);
  const [r, b, d] = await Promise.all(
    ['NotoSans-Regular', 'NotoSans-Bold', 'NotoSansDevanagari-Regular'].map(font),
  );
  const [regular, bold, devanagari] = await Promise.all([
    pdf.embedFont(r!, { subset: true }),
    pdf.embedFont(b!, { subset: true }),
    pdf.embedFont(d!, { subset: true }),
  ]);
  return {
    ...{ regular, bold, devanagari },
    has: {
      latin: new Set(regular.getCharacterSet()),
      devanagari: new Set(devanagari.getCharacterSet()),
    },
  };
}

type Run = { text: string; font: PDFFont };
/** Hindi and Marathi names come from another font than the rest. */
function runs(text: string, f: Fonts, bold: boolean): Run[] {
  const main = bold ? f.bold : f.regular;
  const out: Run[] = [];
  for (const ch of text.normalize('NFC')) {
    const code = ch.codePointAt(0)!;
    const joins = code === 0x200c || code === 0x200d;
    const last = out.at(-1);
    if (joins && last?.font !== f.devanagari) continue;
    const inDevanagari = joins || (!f.has.latin.has(code) && f.has.devanagari.has(code));
    const use = inDevanagari ? f.devanagari : main;
    const known = inDevanagari || f.has.latin.has(code) ? ch : '?';
    if (last && last.font === use) last.text += known;
    else out.push({ text: known, font: use });
  }
  return out;
}
const widthOf = (rs: Run[], size: number) =>
  rs.reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0);

function wrap(text: string, f: Fonts, bold: boolean, size: number, max: number): string[] {
  const fits = (s: string) => widthOf(runs(s, f, bold), size) <= max;
  const lines: string[] = [];
  let line = '';
  for (const word of text.replace(/\s+/gu, ' ').trim().split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // A word longer than a line (an email address) is broken.
    for (const ch of word) {
      if (line && !fits(line + ch)) {
        lines.push(line);
        line = '';
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function write(
  page: PDFPage,
  text: string,
  at: { x: number; y: number; size: number; bold?: boolean; color?: typeof INK },
  f: Fonts,
) {
  let { x } = at;
  for (const r of runs(text, f, at.bold ?? false)) {
    page.drawText(r.text, { x, y: at.y, size: at.size, font: r.font, color: at.color ?? INK });
    x += r.font.widthOfTextAtSize(r.text, at.size);
  }
}

const phone = (p: string) => {
  try {
    return formatPhone(p);
  } catch {
    return p;
  }
};
const AT = new Intl.DateTimeFormat('en-IN', {
  ...{ timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' },
  ...{ hour: 'numeric', minute: '2-digit', hour12: true },
});

function detailRows(d: TenantDetails): [string, string][] {
  const family = [d.family_name, d.family_relation && `(${d.family_relation})`]
    .filter(Boolean)
    .join(' ');
  return [
    ['Phone', phone(d.phone)],
    ['Email', d.email ?? 'Not given'],
    ['Home town', d.home_town ?? 'Not given'],
    ['College or company', d.work ?? 'Not given'],
    [
      'Family contact',
      family
        ? [family, d.family_phone && phone(d.family_phone)].filter(Boolean).join(', ')
        : 'Not given',
    ],
    ['Room and bed', d.room ? `${d.floor}, Room ${d.room}, ${d.bed}` : 'None'],
    ['Rent', d.rent ? `${formatINR(d.rent)} a month` : 'Not set'],
    ['Deposit', d.deposit ? formatINR(d.deposit) : 'None'],
    ['Move-in date', formatDate(d.join_date, true)],
    [
      'House rules accepted',
      d.rules_accepted_at ? AT.format(new Date(d.rules_accepted_at)) : 'Not recorded',
    ],
  ];
}

type Matrix = [number, number, number, number, number, number];
/** Puts a picture, stored in one of the 8 EXIF positions, upright into the box x, y, w, h. */
function upright(o: number, x: number, y: number, w: number, h: number): Matrix {
  switch (o) {
    case 2:
      return [-w, 0, 0, h, x + w, y];
    case 3:
      return [-w, 0, 0, -h, x + w, y + h];
    case 4:
      return [w, 0, 0, -h, x, y + h];
    case 5:
      return [0, -h, -w, 0, x + w, y + h];
    case 6:
      return [0, -h, w, 0, x, y + h];
    case 7:
      return [0, h, w, 0, x, y];
    case 8:
      return [0, h, -w, 0, x + w, y];
    default:
      return [w, 0, 0, h, x, y];
  }
}

/** Something to place on a page, with its upright size in points at its largest. */
interface Piece {
  label: string;
  /** Null: `note` says why it isn't here. */
  ref: PDFRef | null;
  note?: string;
  w: number;
  h: number;
  /** Two of these share a page. */
  card: boolean;
  /** `w` and `h` are those of the drawn box. */
  matrix: (x: number, y: number, w: number, h: number) => Matrix;
}

const note = (label: string, text: string): Piece => ({
  ...{ label, note: text, ref: null, w: 0, h: 0, card: false },
  matrix: (x, y, w, h) => [w, 0, 0, h, x, y],
});

const pngPixels = (b: Uint8Array) => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return v.getUint32(16) * v.getUint32(20);
};

async function pieces(pdf: PDFDocument, file: PdfFile): Promise<Piece[]> {
  const label = idTypeLabel(file.type);
  if (!file.bytes) return [note(label, 'This file couldn’t be opened. Try the download again.')];
  if (file.contentType === 'application/pdf') return pdfPieces(pdf, label, file.bytes);
  const jpeg = file.contentType === 'image/jpeg';
  if (!jpeg && pngPixels(file.bytes) > MAX_PIXELS)
    return [note(label, 'This picture is too large to print here. Open it on their page.')];
  const image = await (jpeg ? pdf.embedJpg(file.bytes) : pdf.embedPng(file.bytes));
  const turn = jpeg ? jpegOrientation(file.bytes) : 1;
  const [pw, ph] = turn >= 5 ? [image.height, image.width] : [image.width, image.height];
  return [
    {
      ...{ label, ref: image.ref, w: (pw * 72) / MIN_DPI, h: (ph * 72) / MIN_DPI },
      card: pw > ph,
      matrix: (x, y, w, h) => upright(turn, x, y, w, h),
    },
  ];
}

/** Every page of an uploaded PDF, each on a page of its own. */
async function pdfPieces(pdf: PDFDocument, label: string, bytes: Uint8Array): Promise<Piece[]> {
  let source: PDFDocument;
  try {
    source = await PDFDocument.load(bytes);
  } catch (e) {
    const locked = e instanceof Error && /encrypt/i.test(e.message);
    return [
      note(
        label,
        locked
          ? 'This PDF is locked with a password, so it can’t be shown here. Open it on their page.'
          : 'This PDF is damaged and can’t be shown here. Ask for a new one.',
      ),
    ];
  }
  const all = source.getPages();
  const out: Piece[] = [];
  for (const [i, p] of all.entries()) {
    const box = p.getCropBox();
    const part = all.length > 1 ? `${label}, page ${i + 1} of ${all.length}` : label;
    const { width: bw, height: bh } = box;
    // A page with nothing on it can't be copied.
    if (!p.node.Contents()) {
      out.push(note(part, 'This page is empty.'));
      continue;
    }
    const inside = await pdf.embedPage(p, {
      ...{ left: box.x, bottom: box.y, right: box.x + bw, top: box.y + bh },
    });
    const angle = ((p.getRotation().angle % 360) + 360) % 360;
    const side = angle === 90 || angle === 270;
    out.push({
      ...{ label: part, ref: inside.ref, card: false },
      ...(side ? { w: bh, h: bw } : { w: bw, h: bh }),
      matrix: (x, y, w, h) => {
        const o = { 90: 6, 180: 3, 270: 8 }[angle] ?? 1;
        const m = upright(o, x, y, w, h);
        // A page is as large as its box; a picture is 1 by 1.
        return [m[0] / bw, m[1] / bw, m[2] / bh, m[3] / bh, m[4], m[5]];
      },
    });
  }
  return out;
}

/** Draws a piece at the top of a space `height` high, starting at `top`. */
function place(page: PDFPage, p: Piece, top: number, height: number, f: Fonts) {
  write(page, p.label, { x: MARGIN, y: top - 14, size: 14, bold: true }, f);
  if (!p.ref) {
    wrap(p.note ?? '', f, false, 12, WIDTH).forEach((line, i) =>
      write(page, line, { x: MARGIN, y: top - LABEL - 12 - i * 17, size: 12 }, f),
    );
    return;
  }
  const scale = Math.min(1, WIDTH / p.w, (height - LABEL) / p.h);
  const [w, h] = [p.w * scale, p.h * scale];
  const x = MARGIN + (WIDTH - w) / 2;
  const y = top - LABEL - h;
  const name = page.node.newXObject('Doc', p.ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...p.matrix(x, y, w, h)),
    drawObject(name),
    popGraphicsState(),
  );
}

export async function tenantPdf(d: TenantDetails, files: PdfFile[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const f = await loadFonts(pdf);
  pdf.setTitle(`${d.name}, ${d.pg.name}`);
  pdf.setProducer('DwellDesk');
  pdf.setCreator('DwellDesk');
  const add = () => pdf.addPage([PAGE.w, PAGE.h]);
  const TOP = PAGE.h - MARGIN;

  let page = add();
  let y = TOP - 16;
  const para = (text: string, size: number, bold: boolean, color = INK) => {
    for (const line of wrap(text, f, bold, size, WIDTH)) {
      write(page, line, { x: MARGIN, y, size, bold, color }, f);
      y -= size * 1.4;
    }
  };
  para(d.pg.name, 16, true);
  if (d.pg.address) para(d.pg.address, 11, false, MUTED);
  y -= 22;
  para(d.name, 22, true);
  y -= 8;
  const column = 150;
  for (const [label, value] of detailRows(d)) {
    const lines = wrap(value, f, false, 12, WIDTH - column);
    if (y - lines.length * 17 < MARGIN) {
      page = add();
      y = TOP - 16;
    }
    page.drawLine({
      start: { x: MARGIN, y: y + 17 },
      end: { x: MARGIN + WIDTH, y: y + 17 },
      thickness: 0.5,
      color: rgb(0.85, 0.82, 0.76),
    });
    write(page, label, { x: MARGIN, y, size: 11, color: MUTED }, f);
    for (const line of lines) {
      write(page, line, { x: MARGIN + column, y, size: 12 }, f);
      y -= 17;
    }
    y -= 10;
  }

  const all: Piece[] = [];
  for (const file of files) {
    try {
      all.push(...(await pieces(pdf, file)));
    } catch {
      all.push(note(idTypeLabel(file.type), 'This file is damaged and can’t be shown here.'));
    }
  }
  const half = (HEIGHT - GAP) / 2;
  for (let i = 0; i < all.length; i++) {
    const piece = all[i]!;
    const next = all[i + 1];
    const p = add();
    if (piece.card && next?.card) {
      place(p, piece, TOP, half, f);
      place(p, next, TOP - half - GAP, half, f);
      i++;
    } else place(p, piece, TOP, HEIGHT, f);
  }
  return pdf.save();
}
