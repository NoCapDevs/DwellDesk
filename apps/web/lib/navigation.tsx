import type { NavItem } from '@dwelldesk/ui';

const icon = (d: string) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-6 w-6"
  >
    <path d={d} />
  </svg>
);

const HOME = 'M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z';
const BEDS = 'M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M7 9V6h4v3';
const RUPEE = 'M6 3h12M6 8h12M14 21 6 13h3a5 5 0 0 0 0-10';
const CASH = 'M2 7h20v10H2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 7v10M18 7v10';
const BUILDING =
  'M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M3 21h18M8 7h4M8 11h4M8 15h4';
const WRENCH =
  'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z';
const PEOPLE =
  'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8';

/**
 * Navigation per role. "Hide, don't lock": a role only gets the items it can use.
 * Wardens never get money totals, staff, settings, exports or ID documents.
 */
export const ownerNav: readonly NavItem[] = [
  { href: '/owner', label: 'Home', icon: icon(HOME) },
  { href: '/owner/beds', label: 'Beds', icon: icon(BEDS) },
  { href: '/owner/rent', label: 'Rent', icon: icon(RUPEE) },
  { href: '/owner/staff', label: 'Staff', icon: icon(PEOPLE) },
  { href: '/owner/setup', label: 'Building', icon: icon(BUILDING) },
];

export const wardenNav: readonly NavItem[] = [
  { href: '/warden', label: 'Today', icon: icon(HOME) },
  { href: '/warden/beds', label: 'Beds', icon: icon(BEDS) },
  { href: '/warden/complaints', label: 'Complaints', icon: icon(WRENCH) },
  { href: '/warden/cash', label: 'Cash', icon: icon(CASH) },
];
