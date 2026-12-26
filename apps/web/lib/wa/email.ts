import { createTransport } from 'nodemailer';
import { VIEW_PATH } from './templates';

/** What the database should hear (`wa_email_result`): sent, not sent, or maybe sent. */
export type EmailResult = '' | 'email_failed' | 'email_unsure';

/** The email that replaces a WhatsApp message that couldn't be delivered. */
export interface EmailSender {
  send(to: string, subject: string, text: string): Promise<EmailResult>;
}

/**
 * Gmail and Amazon handle these outside India, so they never hold a name, amount or phone number:
 * only the PG and a link. The link opens the same page as the message's View button.
 */
export function alertEmail(pg: string, code: string, site: string) {
  const subject = `Something needs you at ${pg.replace(/\s+/gu, ' ').trim()}`;
  const text = [
    `${subject}.`,
    `Open DwellDesk: ${site}${VIEW_PATH}${code}`,
    'We emailed you because this couldn’t reach you on WhatsApp. To stop these, turn WhatsApp messages off in DwellDesk or send STOP on WhatsApp.',
  ].join('\n\n');
  return { subject, text };
}

export interface Warning {
  kind: 'failures' | 'waiting' | 'typed' | 'automatic' | 'figures';
  amount: number;
  /** The PG furthest over its daily limit, or whose figures differ. */
  pg: string | null;
  others: number;
}

/** The email to founders when something looks wrong. No names of people, texts or amounts. */
export function warningEmail(w: Warning, site: string) {
  const pg = (w.pg ?? 'A PG').replace(/\s+/gu, ' ').trim();
  const others = w.others
    ? ` ${w.others} more ${w.others === 1 ? 'PG is' : 'PGs are'} also over.`
    : '';
  const [subject, more] = {
    failures: [`${w.amount} WhatsApp messages failed in 15 minutes`, ''],
    waiting: [`A WhatsApp message has waited ${w.amount} minutes for its reply`, ''],
    typed: [`${pg} sent ${w.amount} WhatsApp messages today`, others],
    automatic: [`${pg} was sent ${w.amount} automatic messages today`, others],
    figures: [
      `WhatsApp and the website show different figures for ${pg}`,
      w.others ? ` Also for ${w.others} more ${w.others === 1 ? 'PG' : 'PGs'}.` : '',
    ],
  }[w.kind] as [string, string];
  const text = `${subject}.${more}\n\nSee what is wrong, or switch it off: ${site}/founders`;
  return { subject: `DwellDesk: ${subject}`, text };
}

type Env = Record<
  'EMAIL_HOST' | 'EMAIL_USER' | 'EMAIL_PASSWORD' | 'EMAIL_FROM' | 'VERCEL_ENV',
  string | undefined
>;

export function smtpSender(
  smtp: { host: string; port: number; secure: boolean; user: string; password: string },
  from: string,
): EmailSender {
  const transport = createTransport({
    ...{ host: smtp.host, port: smtp.port, secure: smtp.secure },
    auth: { user: smtp.user, pass: smtp.password },
    ...{ connectionTimeout: 8_000, greetingTimeout: 8_000, socketTimeout: 12_000 },
  });
  return {
    async send(to, subject, text) {
      try {
        await transport.sendMail({ from, to, subject, text });
        return '';
      } catch (error) {
        // The mail server said no, or we never got as far as the message. Anything else may have gone.
        const e = error as { code?: string; responseCode?: number };
        return e.responseCode || ['EAUTH', 'EENVELOPE', 'EDNS'].includes(e.code ?? '')
          ? 'email_failed'
          : 'email_unsure';
      }
    },
  };
}

/** Never prints the address. Local and preview only. */
const logSender: EmailSender = {
  send(_to, subject, text) {
    console.info(`[wa] email (log mode): ${subject}\n${text}`);
    return Promise.resolve('');
  },
};

/** Null until the mailbox is set up; WhatsApp then keeps trying every hour instead. */
export function selectEmailSender(env: Env): EmailSender | null {
  const { EMAIL_HOST: host, EMAIL_USER: user, EMAIL_PASSWORD: password, EMAIL_FROM: from } = env;
  if (!host) return null;
  if (host === 'log') return env.VERCEL_ENV === 'production' ? null : logSender;
  if (!user || !password || !from) {
    console.error(JSON.stringify({ msg: 'wa.email_not_configured' }));
    return null;
  }
  return smtpSender({ host, port: 465, secure: true, user, password }, from);
}

export const emailSenderFromEnv = (): EmailSender | null =>
  selectEmailSender({
    EMAIL_HOST: process.env.EMAIL_HOST,
    EMAIL_USER: process.env.EMAIL_USER,
    EMAIL_PASSWORD: process.env.EMAIL_PASSWORD,
    EMAIL_FROM: process.env.EMAIL_FROM,
    VERCEL_ENV: process.env.VERCEL_ENV,
  });
