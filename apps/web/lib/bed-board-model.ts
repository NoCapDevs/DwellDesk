import {
  addDays,
  compare,
  formatDate,
  localDate,
  type LocalDate,
  type Paise,
} from '@dwelldesk/core';
import type { Tone } from '@dwelldesk/ui';

/** Bed board model (spec docs/specs/2026-12-12-bed-board). Pure: no data access. */
export type BedStatus = 'vacant' | 'reserved' | 'occupied' | 'on_notice' | 'blocked';
export type BoardFilter = 'all' | 'empty' | 'leaving' | 'new' | 'maintenance' | 'due';

export interface BoardBed {
  id: string;
  label: string;
  status: BedStatus;
  tenancyId: string | null;
  tenantName: string | null;
  joinDate: LocalDate | null;
  inBedSince: LocalDate | null;
  leavingOn: LocalDate | null;
  nextTenancyId: string | null;
  nextTenantName: string | null;
  joiningOn: LocalDate | null;
  /** An open joining link holds this empty bed until then (ISO time). */
  heldUntil?: string | null;
}
export interface BoardRoom {
  id: string;
  name: string;
  beds: BoardBed[];
}
export interface BoardFloor {
  id: string;
  name: string;
  rooms: BoardRoom[];
}

export const NEW_TENANT_DAYS = 30;

export function allBeds(floors: readonly BoardFloor[]): BoardBed[] {
  return floors.flatMap((f) => f.rooms.flatMap((r) => r.beds));
}

export function countBoard(floors: readonly BoardFloor[]) {
  const counts = { total: 0, empty: 0, joining: 0, occupied: 0, leaving: 0, blocked: 0 };
  for (const bed of allBeds(floors)) {
    counts.total++;
    if (bed.status === 'vacant') counts.empty++;
    else if (bed.status === 'reserved') counts.joining++;
    else if (bed.status === 'blocked') counts.blocked++;
    else {
      counts.occupied++;
      if (bed.status === 'on_notice') counts.leaving++;
    }
  }
  return counts;
}

/**
 * Name and place of everyone who has a bed, by stay: the bed they are in today, else the one they
 * booked and the day they join.
 */
export function placesOf(
  floors: readonly BoardFloor[],
): Map<string, { name: string; place: string }> {
  const places = new Map<string, { name: string; place: string }>();
  for (const f of floors)
    for (const r of f.rooms)
      for (const b of r.beds) {
        const place = `Room ${r.name} · ${b.label}`;
        if (b.tenancyId) places.set(b.tenancyId, { name: b.tenantName ?? '', place });
        // Who is changing rooms is still in the old one.
        if (b.nextTenancyId && b.joiningOn && !places.has(b.nextTenancyId))
          places.set(b.nextTenancyId, {
            name: b.nextTenantName ?? '',
            place: `${place}, joining ${formatDate(b.joiningOn)}`,
          });
      }
  return places;
}

function isNew(bed: BoardBed, today: LocalDate): boolean {
  return (
    (bed.status === 'occupied' || bed.status === 'on_notice') &&
    bed.joinDate !== null &&
    compare(bed.joinDate, addDays(today, -NEW_TENANT_DAYS)) >= 0
  );
}

export function matchesFilter(
  bed: BoardBed,
  filter: BoardFilter,
  today: LocalDate,
  owing: ReadonlySet<string> = new Set(),
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'empty':
      return bed.status === 'vacant';
    case 'leaving':
      return bed.status === 'on_notice';
    case 'new':
      return isNew(bed, today);
    case 'maintenance':
      return bed.status === 'blocked';
    case 'due':
      return bed.tenancyId !== null && owing.has(bed.tenancyId);
  }
}

/** Keeps only matching beds; drops rooms and floors left empty. */
export function filterBoard(
  floors: readonly BoardFloor[],
  filter: BoardFilter,
  today: LocalDate,
  owing: ReadonlySet<string> = new Set(),
): BoardFloor[] {
  return floors
    .map((f) => ({
      ...f,
      rooms: f.rooms
        .map((r) => ({ ...r, beds: r.beds.filter((b) => matchesFilter(b, filter, today, owing)) }))
        .filter((r) => r.beds.length > 0),
    }))
    .filter((f) => f.rooms.length > 0);
}

export function statusLabel(bed: BoardBed): { text: string; tone: Tone } {
  switch (bed.status) {
    case 'vacant':
      return bed.heldUntil
        ? { text: 'Link sent · held', tone: 'attention' }
        : { text: 'Empty', tone: 'neutral' };
    case 'reserved':
      return {
        text: `Joining ${bed.joiningOn ? formatDate(bed.joiningOn) : ''}`.trim(),
        tone: 'info',
      };
    case 'occupied':
      return { text: 'Occupied', tone: 'good' };
    case 'on_notice':
      return {
        text: `Leaving ${bed.leavingOn ? formatDate(bed.leavingOn) : ''}`.trim(),
        tone: 'warn',
      };
    case 'blocked':
      return { text: 'Blocked', tone: 'maint' };
  }
}

export interface TermRow {
  effective_from: string;
  monthly_rent: number;
  add_ons: unknown;
}
export interface AddOnAmount {
  code: string;
  label: string;
  monthlyAmount: Paise;
}
export interface CurrentRent {
  monthlyRent: Paise;
  addOns: AddOnAmount[];
  /** A later rent already agreed, if any. */
  next: { from: LocalDate; monthlyRent: Paise } | null;
}

function parseAddOns(value: unknown): AddOnAmount[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v: unknown) => {
    if (typeof v !== 'object' || v === null) return [];
    const o = v as Record<string, unknown>;
    return typeof o.code === 'string' &&
      typeof o.label === 'string' &&
      typeof o.monthly_amount === 'number'
      ? [{ code: o.code, label: o.label, monthlyAmount: o.monthly_amount as Paise }]
      : [];
  });
}

/** Rent in force today (or the first one, before joining) and the next agreed change. */
export function currentRent(terms: readonly TermRow[], today: LocalDate): CurrentRent | null {
  const sorted = [...terms].sort((a, b) =>
    compare(localDate(a.effective_from), localDate(b.effective_from)),
  );
  if (sorted.length === 0) return null;
  let index = 0;
  sorted.forEach((t, i) => {
    if (compare(localDate(t.effective_from), today) <= 0) index = i;
  });
  const now = sorted[index]!;
  const later = sorted[index + 1];
  return {
    monthlyRent: now.monthly_rent as Paise,
    addOns: parseAddOns(now.add_ons),
    next: later
      ? { from: localDate(later.effective_from), monthlyRent: later.monthly_rent as Paise }
      : null,
  };
}
