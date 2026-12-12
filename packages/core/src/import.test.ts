import { describe, expect, it } from 'vitest';
import { localDate } from './dates';
import { parseIndianDate, parseTenantSheet } from './import';

const today = localDate('2026-12-13');

describe('parseIndianDate', () => {
  it('reads day-first dates', () => {
    for (const s of [
      '15/03/2025',
      '15-03-2025',
      '15.3.2025',
      '15/03/25',
      '2025-03-15',
      '15 Mar 2025',
      '15-Mar-25',
      '15 March, 2025',
    ]) {
      expect(parseIndianDate(s), s).toBe('2025-03-15');
    }
  });
  it('refuses impossible or unknown dates', () => {
    for (const s of ['31/02/2025', '15 Foo 2025', '2025/03/15', '', 'yesterday'])
      expect(parseIndianDate(s), s).toBeNull();
  });
});

describe('parseTenantSheet', () => {
  it('reads tab-separated rows from a sheet and skips the header', () => {
    const text = [
      'Room\tBed\tName\tMobile\tJoined\tRent\tDeposit\tDues today',
      '101\ta\tAsha Rao\t98000 00101\t15/03/2025\t9,000\t10,000\t4,500',
      '',
      '102\tB\tBina Shah\t+91 98000 00102\t1 Nov 2026\t8000\t\t',
    ].join('\n');
    const { rows, errors } = parseTenantSheet(text, today);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      {
        line: 2,
        room: '101',
        bed: 'A',
        name: 'Asha Rao',
        phone: '+919800000101',
        joinDate: '2025-03-15',
        rent: 900000,
        deposit: 1000000,
        dues: 450000,
      },
      {
        line: 4,
        room: '102',
        bed: 'B',
        name: 'Bina Shah',
        phone: '+919800000102',
        joinDate: '2026-11-01',
        rent: 800000,
        deposit: 0,
        dues: 0,
      },
    ]);
  });

  it('reads comma-separated rows; deposit and dues may be left off', () => {
    const { rows, errors } = parseTenantSheet('201,A,Chitra,9800000103,01-12-2026,7000', today);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ room: '201', deposit: 0, dues: 0, rent: 700000 });
  });

  it('gives plain errors with row numbers', () => {
    const text = [
      '101,A,Asha,12345,15/03/2025,9000,0,0',
      '101,B,Bina,9800000102,15/03/2027,9000,0,0',
      '101,C,Chitra,9800000103,15/03/2025,9000.50,0,0',
      '101,D,Dev,9800000104,15/03/2025,9,000,0,0',
      '101,E,Esha,9800000105,32/01/2025,9000,0,0',
      'just one cell',
      '102,A,Farah,9800000106,15/03/2025,9000,abc,0',
    ].join('\n');
    const { rows, errors } = parseTenantSheet(text, today);
    expect(rows).toEqual([]);
    expect(errors.map((e) => e.message)).toEqual([
      'Row 1: mobile number is not valid',
      'Row 2: joining date is in the future',
      'Row 3: rent must be whole rupees',
      'Row 4: too many columns. Copy from the sheet (tabs) or remove commas from amounts',
      'Row 5: joining date is not valid (use 15/03/2025)',
      'Row 6: expected 8 columns: Room, Bed, Name, Mobile, Joined, Rent, Deposit, Dues today',
      'Row 7: deposit must be whole rupees',
    ]);
  });

  it('catches the same bed or mobile twice', () => {
    const text = [
      '101,A,Asha,9800000101,15/03/2025,9000',
      '101,a,Bina,9800000102,15/03/2025,9000',
      '102,A,Asha,9800000101,15/03/2025,9000',
    ].join('\n');
    expect(parseTenantSheet(text, today).errors.map((e) => e.message)).toEqual([
      'Row 2: room 101 bed a is also on row 1',
      'Row 3: this mobile number is also on row 1',
    ]);
  });

  it('needs room, bed, name and rent', () => {
    const { errors } = parseTenantSheet(
      ',A,Asha,9800000101,15/03/2025,9000\n101,B,,9800000102,15/03/2025,9000\n101,C,Chitra,9800000103,15/03/2025,0',
      today,
    );
    expect(errors.map((e) => e.message)).toEqual([
      'Row 1: room and bed are needed',
      'Row 2: enter the tenant’s name',
      'Row 3: rent must be whole rupees',
    ]);
  });

  it('caps the number of rows', () => {
    const many = Array.from(
      { length: 302 },
      (_, i) => `R${i},A,T${i},98${String(10000000 + i)},01/01/2026,5000`,
    ).join('\n');
    const { rows, errors } = parseTenantSheet(many, today);
    expect(rows).toHaveLength(300);
    expect(errors).toEqual([
      { line: 301, message: 'Row 301: import at most 300 tenants at a time' },
    ]);
  });
});
