/**
 * Every word the WhatsApp assistant understands. To teach it a word, add it here; nothing else
 * changes. Capitals, punctuation and one wrong letter in words of 5 letters or more are handled
 * by the matcher, so list each word once, in small letters.
 *
 * A word that is not here (and is not a name, room or amount) makes the whole message "not
 * understood". That is on purpose: never add words like "not", "nahi", "will" or "kal" on their
 * own, because they change what a message means.
 */

export const MENU_ITEMS = [
  'today',
  'rent_due',
  'empty_beds',
  'find_resident',
  'complaints',
  'cash_with_warden',
  'record_cash',
  'approvals',
  'complaint_fixed',
] as const;
export type MenuItem = (typeof MENU_ITEMS)[number];

/** Only the owner decides these (the plan's table). */
export const OWNER_ONLY: ReadonlySet<MenuItem> = new Set(['approvals']);

export type Meaning =
  // Menu items a word names by itself.
  | 'today'
  | 'rent_due'
  | 'empty_beds'
  | 'complaints'
  | 'approvals'
  // Parts of cash messages.
  | 'cash'
  | 'cash_held'
  | 'held_by'
  | 'held_by_me'
  | 'warden'
  // "204 fixed".
  | 'fixed'
  // Shows Today when it is the whole message.
  | 'greeting'
  // Small words with no effect; the last three rule out some or all actions.
  | 'filler'
  | 'ask'
  | 'request'
  // As request; "give 6000 cash" is money going out, not money received.
  | 'hand_over'
  // Known, but it must never match anything.
  | 'never';

/** These count only when they are the whole message. */
export const MENU_WORDS: readonly string[] = ['menu', 'help', 'madad', 'मेन्यू', 'मदद'];
/** Typed instead of tapping Confirm. They save nothing. */
export const YES_WORDS: readonly string[] = [
  'yes',
  'yes please',
  'haan',
  'han',
  'haan ji',
  'ha',
  'ji',
  'ok',
  'okay',
  'confirm',
  'हाँ',
  'हां',
  'जी',
];
export const CHANGE_PG_WORDS: readonly string[] = [
  'change pg',
  'switch pg',
  'other pg',
  'pg change',
  'pg badlo',
  'pg badal',
  'pg badalna',
  'dusra pg',
  'doosra pg',
];

export const WORDS: Record<Meaning, readonly string[]> = {
  today: ['today', 'aaj', 'आज'],
  rent_due: [
    'rent due',
    'due rent',
    'rent dues',
    'rent pending',
    'pending rent',
    'rent baaki',
    'rent baki',
    'baaki rent',
    'baki rent',
    'kiraya baaki',
    'kiraya baki',
    'baaki',
    'baki',
    'bakaya',
    'pending',
    'due',
    'dues',
    'unpaid',
    'unpaid rent',
    'not paid',
    'rent not paid',
    'who has not paid',
    'kisne nahi diya',
    'kisne nahin diya',
    'kisne rent nahi diya',
    'kisne kiraya nahi diya',
    'kisne paise nahi diye',
    'बाकी',
    'बाक़ी',
    'बकाया',
    'किराया बाकी',
    'किसने नहीं दिया',
    'किसने किराया नहीं दिया',
  ],
  empty_beds: ['empty', 'khaali', 'khali', 'vacant', 'vacancy', 'free bed', 'free beds', 'खाली'],
  complaints: [
    'complaint',
    'complaints',
    'complain',
    'problem',
    'problems',
    'shikayat',
    'shikayatein',
    'pending complaint',
    'pending complaints',
    'शिकायत',
    'शिकायतें',
  ],
  // Shows what is waiting. Typing it never approves anything.
  approvals: [
    'approve',
    'approval',
    'approvals',
    'pending approval',
    'pending approvals',
    'manjoori',
    'मंजूरी',
  ],
  cash: ['cash', 'nakad', 'कैश', 'नकद'],
  cash_held: ['cash kitna', 'kitna cash', 'how much cash', 'cash in hand', 'कितना कैश', 'कैश कितना'],
  held_by: ['with', 'ke paas', 'के पास'],
  held_by_me: ['with me', 'mere paas', 'मेरे पास'],
  warden: ['warden', 'वार्डन'],
  fixed: ['fixed', 'theek', 'thik', 'ठीक'],
  greeting: [
    'hi',
    'hii',
    'hello',
    'hey',
    'namaste',
    'good morning',
    'good afternoon',
    'good evening',
    'नमस्ते',
  ],
  filler: [
    ...['a', 'an', 'the', 'is', 'are', 'of', 'in', 'from', 'my', 'and'],
    ...['sir', 'madam', 'mam', 'ji', 'bhai', 'bhaiya', 'जी'],
    ...['room', 'rooms', 'bed', 'beds', 'kamra', 'kamre', 'number', 'कमरा', 'बेड'],
    ...['list', 'details', 'entry', 'mark', 'received', 'mila', 'diya'],
    ...[
      'hai',
      'hain',
      'h',
      'ka',
      'ki',
      'ke',
      'ne',
      'se',
      'mein',
      'है',
      'हैं',
      'का',
      'की',
      'के',
      'ने',
      'से',
    ],
    ...['hua', 'ho gaya', 'ho gya', 'hogaya', 'हो गया'],
  ],
  ask: [
    'kitna',
    'kitne',
    'kitni',
    'kaun',
    'kon',
    'kya',
    'who',
    'which',
    'what',
    'how many',
    'कितना',
    'कितने',
    'क्या',
    'कौन',
  ],
  // "204 theek karo" asks for a repair; it doesn't say one is done.
  request: [
    ...['please', 'pls', 'plz', 'show', 'me', 'tell', 'record', 'add', 'do'],
    ...['dikhao', 'dikha do', 'batao', 'bata do', 'karo', 'kar do', 'kardo'],
    ...['दिखाओ', 'बताओ', 'करो', 'कर दो'],
  ],
  hand_over: ['send', 'give', 'bhejo', 'bhej do', 'भेजो'],
  // "Theek hai" is "OK", not "fixed".
  never: ['theek hai', 'thik hai', 'theek h', 'thik h', 'ठीक है'],
};
