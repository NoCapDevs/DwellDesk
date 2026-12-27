import { localDate, type Paise } from '@dwelldesk/core';
import { degrees, PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { TenantDetails } from './tenant-details';
import { tenantPdf, type PdfFile } from './tenant-pdf';

const day = localDate('2027-01-01');
const details: TenantDetails = {
  ...{ tenancy_id: 't', property_id: 'p', status: 'active', name: 'अदिती देशमुख Aditi' },
  pg: { name: 'Skyline PG', address: '12 Hill Road, Mumbai' },
  ...{ phone: '+919876543210', email: 'a@example.test', home_town: 'Nagpur', work: null },
  ...{ family_name: 'राजेश्री', family_relation: 'Mother', family_phone: '+919421030220' },
  ...{ floor: 'Floor 1', room: '101', bed: 'B', join_date: day, bill_from: null },
  ...{ move_out_date: null, rent: 1_050_000 as Paise, deposit: 2_100_000 as Paise },
  ...{ deposit_held: 0 as Paise, rules_accepted_at: '2026-12-25T10:15:00Z', documents: [] },
};
/** A white PNG: signature, header, no pixels needed to read its size. */
async function png(w: number, h: number): Promise<Uint8Array> {
  const { deflateSync, crc32 } = await import('node:zlib');
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 0, 0, 0, 0], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', head),
      chunk('IDAT', deflateSync(Buffer.alloc((w + 1) * h, 255))),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
const picture = async (w: number, h: number): Promise<PdfFile> => ({
  ...{ type: 'aadhaar', contentType: 'image/png', bytes: await png(w, h) },
});
const made = async (files: PdfFile[]) => PDFDocument.load(await tenantPdf(details, files));

describe('tenantPdf', () => {
  it('details alone are one A4 page, upright', async () => {
    const pages = (await made([])).getPages();
    expect(pages).toHaveLength(1);
    const { width, height } = pages[0]!.getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
  });
  it('two sideways cards share a page; a tall picture has its own', async () => {
    const [card, tall] = [await picture(300, 200), await picture(200, 300)];
    expect((await made([card, card])).getPageCount()).toBe(2);
    expect((await made([card, card, card])).getPageCount()).toBe(3);
    expect((await made([card, tall, card])).getPageCount()).toBe(4);
  });
  it('an uploaded PDF keeps every page', async () => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 3; i++)
      pdf.addPage([842, 595]).drawRectangle({ x: 10, y: 10, width: 50, height: 50 });
    pdf.getPage(2).setRotation(degrees(90));
    pdf.addPage(); // empty
    const file = { type: 'passport', contentType: 'application/pdf', bytes: await pdf.save() };
    expect((await made([file])).getPageCount()).toBe(5);
  });
  it('a file that can’t be read gets a page that says so, and the rest is still there', async () => {
    const bad = { type: 'pan', contentType: 'image/jpeg', bytes: new Uint8Array([255, 216, 255]) };
    const none = { type: 'pan', contentType: null, bytes: null };
    const broken = { type: 'pan', contentType: 'application/pdf', bytes: new Uint8Array([37]) };
    expect((await made([bad, none, broken, await picture(300, 200)])).getPageCount()).toBe(5);
  });
});
