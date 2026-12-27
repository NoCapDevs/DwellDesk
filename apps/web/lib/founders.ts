import { notFound } from 'next/navigation';
import { z } from 'zod';
import type { Supabase } from '@/lib/supabase/server';

/**
 * What the founder page shows. The database checks the person is a founder on every call, and
 * never returns a phone number, an amount or a resident's name.
 * Spec: docs/specs/2026-12-26-wa-task-12-founder-page/spec.md
 */
export const PAGE_SIZE = 25;

const overview = z.object({
  waiting_since: z.string().nullable(),
  failed_today: z.number(),
  people: z.number(),
  people_limit: z.number(),
  emails: z.number(),
  emails_limit: z.number(),
  email_on: z.boolean(),
  assistant_on: z.boolean(),
  messages_on: z.boolean(),
  /** The last morning's comparison with the website. Null before the first. */
  figures: z
    .object({
      at: z.string(),
      checked: z.number(),
      live: z.number(),
      different: z.array(
        z.object({ pg: z.string(), city: z.string(), figures: z.array(z.string()) }),
      ),
      same_since: z.string().nullable(),
    })
    .nullable(),
});
export type FounderOverview = z.infer<typeof overview>;

const failure = z.object({
  id: z.string(),
  at: z.string(),
  type: z.string(),
  to_role: z.enum(['owner', 'warden', 'resident', 'unknown']),
  error: z.string(),
  tries: z.number(),
  email: z.enum(['none', 'waiting', 'sent', 'failed']),
  can_retry: z.boolean(),
  pg: z.string().nullable(),
  city: z.string().nullable(),
});
export type FounderFailure = z.infer<typeof failure>;

const seat = z.enum(['none', 'chosen', 'connected']);
const pg = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  answers: z.boolean(),
  actions: z.boolean(),
  messages: z.boolean(),
  owner: seat,
  warden: seat,
  failed: z.number(),
  in_7: z.number(),
  out_7: z.number(),
  in_30: z.number(),
  out_30: z.number(),
});
export type FounderPg = z.infer<typeof pg>;

const phrase = z.object({
  text: z.string(),
  times: z.number(),
  pg: z.string(),
  role: z.string().nullable(),
  at: z.string(),
});

const page = <T extends z.ZodType>(row: T) => z.object({ count: z.number(), rows: z.array(row) });

/** Anyone who isn't a founder gets "not found", signed in or not. */
function read<T extends z.ZodType>(
  shape: T,
  { data, error }: { data: unknown; error: { code: string } | null },
): z.infer<T> {
  if (error?.code === '42501') notFound();
  if (error) throw new Error(`founders: ${error.code}`);
  return shape.parse(data);
}

export const loadOverview = async (db: Supabase) =>
  read(overview, await db.rpc('founder_overview'));

export const loadFailed = async (
  db: Supabase,
  f: { pg: string; day: string; type: string; page: number },
) =>
  read(
    page(failure),
    await db.rpc('founder_failed', {
      p_pg: f.pg,
      // null means any day; the generated type doesn't know the argument is nullable.
      p_day: (f.day || null) as string,
      p_type: f.type,
      p_page: f.page,
    }),
  );

/** Reading this is recorded. */
export const loadNotUnderstood = async (db: Supabase) =>
  read(z.array(phrase), await db.rpc('founder_not_understood'));

export const loadPgs = async (db: Supabase, search: string, n: number) =>
  read(page(pg), await db.rpc('founder_pgs', { p_search: search, p_page: n }));

export const MESSAGE_TYPES: Record<string, string> = {
  answer: 'Answer to a message',
  payment_to_check: 'Payment to check',
  cash_wrong: 'Resident says the cash is wrong',
  flag_reply: 'Warden replied to a flag',
  new_tenant: 'New resident to approve',
  complaint_late: 'Complaint open 48 hours',
  complaint_new: 'New complaint',
  payment_flagged: 'Payment flagged',
  cash_claimed: 'Resident says they paid cash',
  rent_due: 'Rent is ready',
  bill_updated: 'Bill updated',
  cash_to_confirm: 'Cash to confirm',
  cash_rest_due: 'Cash recorded, rest due',
  payment_approved: 'Payment approved',
  cash_approved: 'Cash approved, rest due',
  proof_again: 'Screenshot asked again',
  complaint_fixed: 'Complaint fixed',
};

const REASONS: Record<string, string> = {
  '100': 'Meta says the message is badly formed',
  '190': 'The WhatsApp token has expired. Make a new one',
  '131026': 'This number can’t get WhatsApp messages',
  '131042': 'Meta billing problem. Check the payment method',
  '131047': 'More than 24 hours since they last wrote',
  '131049': 'Meta held it back to limit messages to this person',
  '131056': 'Too many messages to this person at once',
  '132000': 'The message doesn’t match its approved template',
  '132001': 'The template isn’t approved yet',
  '132015': 'Meta paused this template',
  '132016': 'Meta switched this template off',
  '131048': 'Meta is limiting us: people blocked or reported messages',
  '130429': 'We sent too fast. Meta asked us to slow down',
  '80007': 'We sent too fast. Meta asked us to slow down',
  '429': 'We sent too fast. Meta asked us to slow down',
  '401': 'Meta refused our token',
  '403': 'Meta refused our token',
  network: 'Couldn’t connect to Meta',
  unsure: 'Meta didn’t answer, so it may have arrived',
  bad_params: 'Something was missing from the message',
  crash: 'A fault in DwellDesk',
  db: 'DwellDesk’s database didn’t answer',
  gave_up: 'It kept failing, so we stopped trying',
  expired: 'It waited more than 24 hours',
  limit: 'Today’s limit on people was reached',
  email_failed: 'WhatsApp failed, and so did the email',
  email_unsure: 'WhatsApp failed. The email may have gone',
};

/** The reason in plain words, with the code when it is one we don't know. */
export function reasonText(code: string): string {
  const known = Object.hasOwn(REASONS, code) ? REASONS[code] : undefined;
  if (known) return known;
  if (/^5\d\d$/.test(code)) return 'Meta had a problem';
  return `Meta refused it (code ${code})`;
}

/** As `wa_web_figures` names them, in the words of the owner's pages. */
const FIGURES: Record<string, string> = {
  beds: 'Beds',
  filled: 'Filled beds',
  empty: 'Empty beds',
  leaving: 'Residents leaving',
  collected: 'Collected this month',
  owed: 'Still due',
  owing: 'Residents who owe',
  each: 'What a resident owes',
  late: 'Late residents',
  overdue: 'Late rent',
  payments: 'Payments to check',
  cash: 'Cash with warden',
  cash_count: 'Cash entries with warden',
  rates: 'New residents to approve',
  residents: 'New residents to approve',
  notices: 'Notices to confirm',
  complaints: 'Open complaints',
  old_complaints: 'Complaints over 2 days',
  not_checked: 'Couldn’t be checked',
};
export const figureNames = (keys: string[]): string =>
  [...new Set(keys.map((k) => FIGURES[k] ?? k))].join(', ');

export const EMAIL_TEXT: Record<FounderFailure['email'], string> = {
  none: 'No email sent',
  waiting: 'Email waiting to go',
  sent: 'Email sent',
  failed: 'Email tried, not confirmed',
};

const date = z.iso.date();
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? '';

export type FounderTab = 'failed' | 'words' | 'pgs' | 'switches';

/** The address's filters, with anything odd ignored. */
export function founderQuery(q: Record<string, string | string[] | undefined>) {
  const tab = one(q.tab);
  const n = Number(one(q.page));
  return {
    tab: (['words', 'pgs', 'switches'].includes(tab) ? tab : 'failed') as FounderTab,
    pg: one(q.pg).trim().slice(0, 80),
    day: date.safeParse(one(q.day)).success ? one(q.day) : '',
    type: Object.hasOwn(MESSAGE_TYPES, one(q.type)) ? one(q.type) : '',
    page: Number.isInteger(n) && n > 0 && n <= 10_000 ? n : 1,
  };
}
export type FounderQuery = ReturnType<typeof founderQuery>;

/** The same list with other filters. */
export function foundersHref(q: Partial<FounderQuery>): string {
  const p = new URLSearchParams();
  if (q.tab && q.tab !== 'failed') p.set('tab', q.tab);
  if (q.pg) p.set('pg', q.pg);
  if (q.day) p.set('day', q.day);
  if (q.type) p.set('type', q.type);
  if (q.page && q.page > 1) p.set('page', String(q.page));
  return p.size ? `/founders?${p}` : '/founders';
}

/** "3 min", "2 h", "4 days". */
export function waited(since: string, now: number): string {
  const min = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / 1440)} days`;
}
