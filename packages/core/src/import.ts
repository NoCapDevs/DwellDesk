import { fromParts, type LocalDate } from './dates';
import { normalizeIndianPhone } from './format';
import { parseRupeesInput, ZERO, type Paise } from './money';

/** Paste-import of existing tenants (spec docs/specs/2026-12-13-import-tenants). */
export const IMPORT_COLUMNS = [
  'Room',
  'Bed',
  'Name',
  'Mobile',
  'Joined',
  'Rent',
  'Deposit',
  'Dues today',
] as const;
export const MAX_IMPORT_ROWS = 300;

export interface SheetRow {
  readonly line: number;
  readonly room: string;
  readonly bed: string;
  readonly name: string;
  readonly phone: string;
  readonly joinDate: LocalDate;
  readonly rent: Paise;
  readonly deposit: Paise;
  readonly dues: Paise;
}
export interface SheetError {
  readonly line: number;
  readonly message: string;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function safeDate(y: number, m: number, d: number): LocalDate | null {
  const year = y < 100 ? 2000 + y : y;
  try {
    return fromParts(year, m, d);
  } catch {
    return null;
  }
}

/** Day-first Indian dates: 15/03/2025, 15-3-25, 15.03.2025, 2025-03-15, 15 Mar 2025, 15-Mar-25. */
export function parseIndianDate(input: string): LocalDate | null {
  const s = input.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return safeDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  if (m) return safeDate(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{2}|\d{4})$/.exec(s);
  if (m) {
    const word = m[2]!.toLowerCase();
    const month = MONTHS[word] ?? MONTHS[word.slice(0, 3)];
    return month ? safeDate(Number(m[3]), month, Number(m[1])) : null;
  }
  return null;
}

function amount(cell: string, required: boolean): Paise | 'bad' {
  if (cell.trim() === '' || /^-+$/.test(cell.trim()) || cell.trim() === '0')
    return required ? 'bad' : ZERO;
  const p = parseRupeesInput(cell);
  return p === null || p % 100 !== 0 ? 'bad' : p;
}

function isHeader(cells: string[]): boolean {
  return cells.some((c) => /^(room|name|mobile|phone)$/i.test(c.trim()));
}

/**
 * Parse pasted rows (tab-separated from Excel/Sheets, or comma-separated without commas in
 * amounts). Returns every valid row and plain-English errors with their row numbers.
 */
export function parseTenantSheet(
  text: string,
  today: LocalDate,
): { rows: SheetRow[]; errors: SheetError[] } {
  const rows: SheetRow[] = [];
  const errors: SheetError[] = [];
  const lines = text.split(/\r?\n/);
  const seenBeds = new Map<string, number>();
  const seenPhones = new Map<string, number>();
  let count = 0;

  lines.forEach((raw, i) => {
    const line = i + 1;
    if (raw.trim() === '') return;
    const cells = (raw.includes('\t') ? raw.split('\t') : raw.split(',')).map((c) => c.trim());
    if (count === 0 && rows.length === 0 && errors.length === 0 && isHeader(cells)) return;
    count++;
    const err = (message: string) => errors.push({ line, message: `Row ${line}: ${message}` });
    if (count > MAX_IMPORT_ROWS) {
      if (count === MAX_IMPORT_ROWS + 1) err(`import at most ${MAX_IMPORT_ROWS} tenants at a time`);
      return;
    }
    while (cells.length < IMPORT_COLUMNS.length && cells.length >= 6) cells.push('');
    if (cells.length !== IMPORT_COLUMNS.length) {
      return err(
        cells.length > IMPORT_COLUMNS.length && !raw.includes('\t')
          ? 'too many columns. Copy from the sheet (tabs) or remove commas from amounts'
          : `expected ${IMPORT_COLUMNS.length} columns: ${IMPORT_COLUMNS.join(', ')}`,
      );
    }
    const [room, bed, name, mobile, joined, rentCell, depositCell, duesCell] = cells as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    if (!room || !bed) return err('room and bed are needed');
    if (name.length < 1 || name.length > 120) return err('enter the tenant’s name');
    let phone: string;
    try {
      phone = normalizeIndianPhone(mobile);
    } catch {
      return err('mobile number is not valid');
    }
    const joinDate = parseIndianDate(joined);
    if (!joinDate) return err('joining date is not valid (use 15/03/2025)');
    if (joinDate > today) return err('joining date is in the future');
    const rent = amount(rentCell, true);
    if (rent === 'bad') return err('rent must be whole rupees');
    const deposit = amount(depositCell, false);
    if (deposit === 'bad') return err('deposit must be whole rupees');
    const dues = amount(duesCell, false);
    if (dues === 'bad') return err('dues must be whole rupees');

    const bedKey = `${room.toLowerCase()}|${bed.toLowerCase()}`;
    if (seenBeds.has(bedKey))
      return err(`room ${room} bed ${bed} is also on row ${seenBeds.get(bedKey)}`);
    if (seenPhones.has(phone))
      return err(`this mobile number is also on row ${seenPhones.get(phone)}`);
    seenBeds.set(bedKey, line);
    seenPhones.set(phone, line);
    rows.push({ line, room, bed: bed.toUpperCase(), name, phone, joinDate, rent, deposit, dues });
  });
  return { rows, errors };
}
