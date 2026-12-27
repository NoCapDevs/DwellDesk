/**
 * The WhatsApp message templates DwellDesk sends (utility, English): the automatic messages
 * of docs/specs/2026-12-27-rent-proof and those for complaints, and no others. Meta must approve each one before it can be sent; `scripts/wa-templates.mjs`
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
  // To the owner. Payments are decided on the web, where the screenshot is.
  payment_to_check: {
    body: 'A payment is ready to check at {{1}}: {{2}}, {{3}} {{4}}. Open it to see what was sent.',
    example: ['Skyline PG', 'Karan, room 204', 'December rent', '₹9,800'],
    buttons: [view('View payment')],
  },
  cash_wrong: {
    body: 'Please check: {{1}} at {{2}} says the cash amount recorded for {{3}} is wrong. Open it and flag it to your warden.',
    example: ['Karan, room 204', 'Skyline PG', 'December rent'],
    buttons: [view('View payment')],
  },
  flag_reply: {
    body: 'Reply from {{1}} about {{2}} at {{3}}: {{4}}. Open the payment to decide.',
    example: ['Suresh', 'Karan, room 204', 'Skyline PG', 'He gave me the remaining ₹500 in cash'],
    buttons: [view('View payment')],
  },
  new_tenant: {
    body: 'New resident at {{1}}: {{2}}, room {{3}}. Moving in {{4}}. Rent {{5}}, standard rent {{6}}, deposit {{7}}. Phone {{8}}. View the details and ID before approving.',
    example: [
      ...['Skyline PG', 'Aditi Deshmukh', '101', '1 Jan', '₹10,500', '₹10,500', '₹21,000'],
      '98765 43210',
    ],
    buttons: [reply('Approve'), reply('Flag'), view('View details and PDF')],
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
  // To the warden. Never the PG's money, and no screenshots.
  payment_flagged: {
    body: 'The owner flagged the payment of {{1}} at {{2}} for {{3}}: {{4}}. Speak to them, then reply on the rent desk.',
    example: ['Karan, room 204', 'Skyline PG', 'December rent', 'Amount is less than the bill'],
    buttons: [view('Reply')],
  },
  cash_claimed: {
    body: 'Please check: {{1}} at {{2}} says they paid cash for {{3}}. Did you get this cash? Record it on the rent desk.',
    example: ['Karan, room 204', 'Skyline PG', 'December rent'],
    buttons: [view('Open rent desk')],
  },
  // To the resident.
  rent_due: {
    body: 'Hi {{1}}, your {{2}} rent at {{3}} is ready. {{4}}. Due {{5}}. Pay at the PG desk, then send your proof here.',
    example: [
      'Karan',
      'December',
      'Skyline PG',
      'Rent ₹9,500 + late fee ₹300. Total ₹9,800',
      '5 Dec',
    ],
    buttons: [view('Open bill')],
  },
  bill_updated: {
    body: 'Hi {{1}}, your bill for {{2}} at {{3}} was updated. New total {{4}}. Open it to see the details.',
    example: ['Karan', 'December rent', 'Skyline PG', '₹9,000'],
    buttons: [view('Open bill')],
  },
  cash_to_confirm: {
    body: 'Hi {{1}}, {{2}} recorded {{3}} cash from you for {{4}} at {{5}}. Is that right? Open the bill to confirm it.',
    example: ['Karan', 'Suresh', '₹9,500', 'December rent', 'Skyline PG'],
    buttons: [view('Confirm cash')],
  },
  cash_rest_due: {
    body: 'Hi {{1}}, {{2}} recorded {{3}} cash for {{4}} at {{5}}. Please pay the remaining {{6}} at the PG desk and send the screenshot.',
    example: ['Karan', 'Suresh', '₹4,000', 'December rent', 'Skyline PG', '₹5,500'],
    buttons: [view('Send screenshot')],
  },
  payment_approved: {
    body: 'Hi {{1}}, your payment of {{2}} for {{3}} at {{4}} is approved. Your receipt is ready.',
    example: ['Karan', '₹9,500', 'December rent', 'Skyline PG'],
    buttons: [view('View receipt')],
  },
  cash_approved: {
    body: 'Hi {{1}}, your {{2}} cash for {{3}} at {{4}} is approved. {{5}} is still due: pay it at the PG desk and send the screenshot.',
    example: ['Karan', '₹4,000', 'December rent', 'Skyline PG', '₹5,500'],
    buttons: [view('Open bill')],
  },
  proof_again: {
    body: 'Hi {{1}}, please send your payment for {{2}} at {{3}} again. The owner says: {{4}}. What you sent before is kept.',
    example: [
      'Karan',
      'December rent',
      'Skyline PG',
      'Pay the missing ₹500 and send that screenshot',
    ],
    buttons: [view('Open bill')],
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
