/**
 * The WhatsApp message templates DwellDesk sends (utility, English). Meta must approve each one
 * before it can be sent; `scripts/wa-templates.mjs` submits them. No imports: that script loads
 * this file directly. An approved template's wording is changed by adding a new name here.
 */
export interface WaTemplate {
  /** Text with {{1}}, {{2}}…; never starts or ends with one (Meta's rule). */
  body: string;
  /** One sample per placeholder, for Meta's review. */
  example: readonly string[];
}

export const TEMPLATE_LANGUAGE = 'en';
export const BUTTON_TEXT = 'Open DwellDesk';

export const TEMPLATES = {
  dd_payment_waiting: {
    body: 'Payment to check at {{1}}: {{2}} from {{3}}. Open DwellDesk to confirm or reject it.',
    example: ['Sunrise Koramangala', '₹9,000', 'Asha Rao'],
  },
  dd_cash_handover: {
    body: 'Cash handover at {{1}}: {{2}}, {{3}} in all. Open DwellDesk to check the cash and confirm it.',
    example: ['Sunrise Koramangala', '3 payments', '₹27,000'],
  },
  dd_rate_waiting: {
    body: 'Rent to approve at {{1}}: {{2}} joined at {{3}} a month, which is not your standard rent. Open DwellDesk to decide.',
    example: ['Sunrise Koramangala', 'Asha Rao', '₹8,500'],
  },
  dd_notice_waiting: {
    body: 'Notice at {{1}}: {{2}} wants to leave on {{3}}. Open DwellDesk to confirm the date.',
    example: ['Sunrise Koramangala', 'Asha Rao', '31 Jan 2027'],
  },
  dd_complaint_new: {
    body: 'New complaint at {{1}}: {{2}}, from {{3}}. Open DwellDesk to see it and update them.',
    example: ['Sunrise Koramangala', 'Water / plumbing', 'Asha Rao'],
  },
} as const satisfies Record<string, WaTemplate>;

export type TemplateName = keyof typeof TEMPLATES;

/** The message as the person will read it. */
export function renderTemplate(name: TemplateName, values: readonly string[]): string {
  return TEMPLATES[name].body.replace(
    /\{\{(\d+)\}\}/g,
    (_, n: string) => values[Number(n) - 1] ?? '',
  );
}
