export const CATEGORIES = [
  ['electrical', 'Electrical'],
  ['plumbing', 'Water / plumbing'],
  ['cleaning', 'Cleaning'],
  ['furniture', 'Furniture'],
  ['wifi', 'Wi-Fi'],
  ['food', 'Food'],
  ['other', 'Other'],
] as const;
export type Category = (typeof CATEGORIES)[number][0];
export const CATEGORY_KEYS = [
  'electrical',
  'plumbing',
  'cleaning',
  'furniture',
  'wifi',
  'food',
  'other',
] as const satisfies readonly Category[];
export const categoryLabel = (c: string) => CATEGORIES.find(([k]) => k === c)?.[1] ?? 'Other';
