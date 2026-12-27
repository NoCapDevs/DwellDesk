import type { NavItem } from '@dwelldesk/ui';

const icon = (d: string) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-6 w-6"
  >
    <path d={d} />
  </svg>
);

const HOME = 'M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z';
// Rooms: four tiles, as in the V4 prototype.
const BEDS =
  'M5.5 4h4A1.5 1.5 0 0 1 11 5.5v4A1.5 1.5 0 0 1 9.5 11h-4A1.5 1.5 0 0 1 4 9.5v-4A1.5 1.5 0 0 1 5.5 4zM14.5 4h4A1.5 1.5 0 0 1 20 5.5v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 13 9.5v-4A1.5 1.5 0 0 1 14.5 4zM5.5 13h4a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 9.5 20h-4A1.5 1.5 0 0 1 4 18.5v-4A1.5 1.5 0 0 1 5.5 13zM14.5 13h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5z';
const RUPEE = 'M7 5h10M7 9h10M13 19L7 13h3a4 4 0 0 0 0-8';
const CASH = 'M2 7h20v10H2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 7v10M18 7v10';
// The PG's setup: stacked layers, as in the V4 prototype.
const BUILDING = 'M12 3l8 4.5-8 4.5-8-4.5zM4 12l8 4.5 8-4.5M4 16.5l8 4.5 8-4.5';
const WRENCH = 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5z';
const PEOPLE =
  'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8';

/**
 * Navigation per role. "Hide, don't lock": a role only gets the items it can use.
 * Wardens never get money totals, staff, settings, exports or ID documents.
 */
export const ownerNav: readonly NavItem[] = [
  { href: '/owner', label: 'Home', icon: icon(HOME) },
  { href: '/owner/beds', label: 'Rooms', icon: icon(BEDS) },
  { href: '/owner/rent', label: 'Rent', icon: icon(RUPEE) },
  { href: '/owner/staff', label: 'Staff', icon: icon(PEOPLE) },
  { href: '/owner/setup', label: 'PG', icon: icon(BUILDING) },
];

export const wardenNav: readonly NavItem[] = [
  { href: '/warden', label: 'Today', icon: icon(HOME) },
  { href: '/warden/beds', label: 'Rooms', icon: icon(BEDS) },
  { href: '/warden/complaints', label: 'Complaints', icon: icon(WRENCH) },
  { href: '/warden/cash', label: 'Rent desk', icon: icon(CASH) },
];
