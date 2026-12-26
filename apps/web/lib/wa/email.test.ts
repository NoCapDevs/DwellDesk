import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { alertEmail, selectEmailSender, smtpSender, warningEmail } from './email';

/** A tiny mail server. `data`: its answer to the message itself, or null to hang up instead. */
let server: Server | undefined;
async function mailServer(data: string | null, login = '235 ok') {
  const got: string[] = [];
  server = createServer((socket) => {
    let body = false;
    socket.on('error', () => undefined);
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      const text = chunk.toString();
      got.push(text);
      if (body) {
        if (!text.endsWith('\r\n.\r\n')) return;
        body = false;
        if (data === null) socket.destroy();
        else socket.write(`${data}\r\n`);
      } else if (/^EHLO/i.test(text)) socket.write('250-test\r\n250 AUTH PLAIN\r\n');
      else if (/^AUTH/i.test(text)) socket.write(`${login}\r\n`);
      else if (/^DATA/i.test(text)) {
        body = true;
        socket.write('354 go\r\n');
      } else socket.write('250 ok\r\n');
    });
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const smtp = { host: '127.0.0.1', port, secure: false, user: 'u', password: 'p' };
  return { sender: smtpSender(smtp, 'DwellDesk <a@test.in>'), got };
}
afterEach(() => server?.close());

describe('alertEmail', () => {
  it('says only which PG, with a link', () => {
    const { subject, text } = alertEmail('Skyline\nPG', 'c0de', 'https://x.in');
    expect(subject).toBe('Something needs you at Skyline PG');
    expect(text).toContain('https://x.in/w/c0de');
    expect(text).not.toMatch(/₹|\d{4,}/);
  });
});

describe('warningEmail', () => {
  it('says what is wrong, with the founder page', () => {
    const w = { pg: 'Skyline', others: 0 };
    expect(warningEmail({ ...w, kind: 'failures', amount: 7 }, 'https://x.in')).toEqual({
      subject: 'DwellDesk: 7 WhatsApp messages failed in 15 minutes',
      text: '7 WhatsApp messages failed in 15 minutes.\n\nSee what is wrong, or switch it off: https://x.in/founders',
    });
    expect(warningEmail({ ...w, kind: 'waiting', amount: 3 }, '').text).toContain('3 minutes');
    expect(warningEmail({ ...w, kind: 'typed', amount: 240, others: 1 }, '').text).toContain(
      'Skyline sent 240 WhatsApp messages today. 1 more PG is also over.',
    );
    expect(warningEmail({ ...w, kind: 'automatic', amount: 90, others: 2 }, '').text).toContain(
      'Skyline was sent 90 automatic messages today. 2 more PGs are also over.',
    );
    expect(warningEmail({ ...w, kind: 'figures', amount: 2, others: 1 }, '')).toEqual({
      subject: 'DwellDesk: WhatsApp and the website show different figures for Skyline',
      text: 'WhatsApp and the website show different figures for Skyline. Also for 1 more PG.\n\nSee what is wrong, or switch it off: /founders',
    });
  });
});

describe('smtpSender', () => {
  it('sends', async () => {
    const { sender, got } = await mailServer('250 queued');
    expect(await sender.send('b@test.in', 'Something needs you', 'Hello')).toBe('');
    expect(got.join('')).toMatch(/RCPT TO:<b@test\.in>[\s\S]*Subject: Something needs you/);
  });
  it('knows when it did not go', async () => {
    const refused = await mailServer('554 no');
    expect(await refused.sender.send('b@test.in', 's', 't')).toBe('email_failed');
    server?.close();
    const login = await mailServer('250 ok', '535 wrong password');
    expect(await login.sender.send('b@test.in', 's', 't')).toBe('email_failed');
  });
  it('and when it may have', async () => {
    const { sender } = await mailServer(null);
    expect(await sender.send('b@test.in', 's', 't')).toBe('email_unsure');
  });
});

describe('selectEmailSender', () => {
  const env = {
    ...{ EMAIL_HOST: 'smtp.test', EMAIL_USER: 'u', EMAIL_PASSWORD: 'p', EMAIL_FROM: 'f' },
    VERCEL_ENV: undefined,
  };
  it('is off until every setting is there', () => {
    expect(selectEmailSender({ ...env, EMAIL_HOST: undefined })).toBeNull();
    expect(selectEmailSender({ ...env, EMAIL_FROM: '' })).toBeNull();
    expect(selectEmailSender(env)).not.toBeNull();
  });
  it('never only prints in production', () => {
    expect(selectEmailSender({ ...env, EMAIL_HOST: 'log', VERCEL_ENV: 'production' })).toBeNull();
    expect(selectEmailSender({ ...env, EMAIL_HOST: 'log' })).not.toBeNull();
  });
});
