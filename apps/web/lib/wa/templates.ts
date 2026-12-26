/**
 * The WhatsApp message templates DwellDesk sends (utility, English): the nine automatic messages,
 * and no others. Meta must approve each one before it can be sent; `scripts/wa-templates.mjs`
 * submits them. No imports: that script loads this file directly. An approved template's wording is
 * changed by adding a new name here. Spec: docs/specs/2026-12-26-wa-task-10-messages/spec.md
 */
export interface WaTemplate {
  /** Text with {{1}}, {{2}}…; never starts or ends with one (Meta's rule). */
  body: string;
  /** One sample per placeholder, for Meta's review. */
  example: readonly string[];
  /** `reply` answers in WhatsApp; `view` opens `/w/<code>`. At most one `view`, and it comes last. */
  buttons: readonly { kind: 'reply' | 'view'; text: string }[];
}

export const TEMPLATE_LANGUAGE = 'en';
/** Where a `view` button goes, on the web app's address. */
export const VIEW_PATH = '/w/';

const reply = (text: string) => ({ kind: 'reply', text }) as const;
const view = (text: string) => ({ kind: 'view', text }) as const;

export const TEMPLATES = {
  cash_approval: {
    body: 'Payment to check at {{1}}: {{2}} recorded {{3}} from {{4}}. Approve only after you receive the money.',
    example: ['Skyline PG', 'Suresh', '₹6,000 cash', 'Rahul, room 204'],
    buttons: [reply('Approve'), reply('Send back')],
  },
  proof_approval: {
    body: 'Payment to check at {{1}}: {{2}} says they paid {{3}} by UPI, reference {{4}}. Check your bank or UPI app before approving.',
    example: ['Skyline PG', 'Karan, room 204', '₹9,500', '412345678901'],
    buttons: [reply('Approve'), reply('Send back'), view('View payment')],
  },
  new_tenant: {
    body: 'New resident at {{1}}: {{2}}, room {{3}}. Rent {{4}}, standard rent {{5}}, deposit {{6}}, moving in {{7}}. View the details before approving.',
    example: ['Skyline PG', 'Aditi', '101', '₹10,500', '₹10,500', '₹21,000', '1 Jan'],
    buttons: [reply('Approve'), reply('Flag'), view('View details')],
  },
  complaint_late: {
    body: 'A complaint from room {{1}} at {{2}} has been open for more than 48 hours: {{3}}. Open it to see the details.',
    example: ['204', 'Skyline PG', 'geyser not working'],
    buttons: [view('View complaint')],
  },
  complaint_new: {
    body: 'New complaint from room {{1}} at {{2}}: {{3}}. Update it when the work is done.',
    example: ['204', 'Skyline PG', 'geyser not working'],
    buttons: [reply('Mark fixed'), view('View complaint')],
  },
  cash_sent_back: {
    body: 'The owner sent back your entry of {{1}} from {{2}} at {{3}}. Reason: {{4}}. Open the entry to correct it.',
    example: ['₹6,000', 'Rahul, room 204', 'Skyline PG', 'Amount is wrong'],
    buttons: [view('View entry')],
  },
  rent_due: {
    body: 'Hi {{1}}, your {{2}} rent for {{3}} is {{4}}, due by {{5}}. Open the bill to pay and send proof.',
    example: ['Karan', 'December', 'Skyline PG', '₹9,500', '5 Jan'],
    buttons: [view('View bill')],
  },
  payment_approved: {
    body: 'Hi {{1}}, your payment of {{2}} at {{3}} is approved. Your receipt is ready.',
    example: ['Karan', '₹9,500', 'Skyline PG'],
    buttons: [view('View receipt')],
  },
  payment_sent_back: {
    body: 'Hi {{1}}, your payment of {{2}} at {{3}} was sent back. Reason: {{4}}. Open the bill to send it again.',
    example: ['Karan', '₹9,500', 'Skyline PG', 'Amount is wrong'],
    buttons: [view('Send again')],
  },
  complaint_fixed: {
    body: 'Hi {{1}}, your complaint about {{2}} is marked as fixed. Is it working now?',
    example: ['Karan', 'geyser not working'],
    buttons: [reply('Yes, fixed'), reply('Not fixed')],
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
