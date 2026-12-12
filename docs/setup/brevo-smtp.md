# Sending sign-in emails with Brevo (free SMTP)

Supabase's built-in mailer only sends to your project's team members, a few per hour. To
send sign-in codes to anyone (owners, wardens), connect Brevo's free SMTP relay to Supabase.
No code changes: it's all dashboard settings.

**Free plan:** 300 emails a day (about 9,000 a month) once Brevo approves your account for
sending. One sign-in = one email, so this covers the pilot many times over. Check Brevo's
pricing page for current limits.

**Data location:** Brevo is an EU company, so each sign-in email (the address and the code)
passes through its servers outside India. Our rule is that personal data stays in India.
That's acceptable for staging and trying things out; **before the pilot, decide** whether
to keep Brevo for prod or move prod to a Mumbai-hosted sender such as Amazon SES
(`ap-south-1`). Switching later is the same SMTP form in Supabase (step 5).

You need:
- a domain you own, e.g. `dwelldesk.in`, and access to its DNS settings (GoDaddy,
  Hostinger, Cloudflare, …);
- about 30 minutes, plus waiting for DNS (minutes to a few hours).

## 1. Create the Brevo account

1. Sign up at brevo.com with a work email.
2. Fill in the company profile (name, address, website). Brevo reviews new accounts before
   they can send; incomplete profiles get held back.
3. Skip the marketing / contacts setup; we only use transactional email.

## 2. Authenticate your domain (so codes don't land in spam)

Brevo → **Settings → Senders, Domains & Dedicated IPs → Domains → Add a domain** →
enter `dwelldesk.in` → choose to add the records yourself.

Brevo shows a few DNS records (a `brevo-code` TXT record and DKIM records, plus a suggested
DMARC record). In your domain's DNS settings, add **each record exactly as Brevo shows it**
(type, name and value). Then click **Authenticate** in Brevo. If it fails, wait an hour for
DNS to update and try again.

If the domain has no DMARC record yet and Brevo doesn't suggest one, add:

| Type | Name | Value |
|---|---|---|
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:you@dwelldesk.in` |

Gmail and Yahoo reject or spam-folder bulk mail without SPF/DKIM/DMARC, so don't skip this.

## 3. Add the sender

Brevo → **Senders → Add a sender**:
- From name: `DwellDesk`
- From email: `no-reply@dwelldesk.in` (on the domain from step 2)

## 4. Get the SMTP login

Brevo → **Settings → SMTP & API → SMTP** tab:
- note the **SMTP server** (`smtp-relay.brevo.com`), **port** (`587`) and **login**
  (looks like `xxxxxx@smtp-brevo.com`);
- click **Generate a new SMTP key**, name it `supabase-staging`, and copy it. It's shown
  only once. This is a secret: don't put it in the repo or a chat.

Make a separate key for each Supabase project (`supabase-staging`, `supabase-prod`), so one
can be revoked without breaking the other.

## 5. Connect it to Supabase

Supabase → your project → **Authentication → Emails → SMTP Settings** → **Enable custom
SMTP**:

| Field | Value |
|---|---|
| Sender email | `no-reply@dwelldesk.in` |
| Sender name | `DwellDesk` |
| Host | `smtp-relay.brevo.com` |
| Port | `587` |
| Username | your Brevo SMTP login (`…@smtp-brevo.com`) |
| Password | the SMTP key from step 4 |
| Minimum interval between emails | `60` seconds |

Save.

Then **Authentication → Rate Limits**: set **emails sent per hour** to `100` (Supabase only
allows changing it once custom SMTP is on). This is a safety cap well under Brevo's 300 a day.

Also check the email settings and templates from
[supabase-hosted.md](supabase-hosted.md) step 5 are done (Email on, code-only templates).

## 6. Test it

1. Open the site (staging), enter an email that is **not** a Supabase team member, e.g. a
   personal Gmail → **Send code**.
2. The email "Your DwellDesk sign-in code" should arrive within a minute, in the inbox, from
   `DwellDesk <no-reply@dwelldesk.in>`.
3. Enter the code: a new address is asked to name its PG.

If nothing arrives:
- Brevo → **Transactional → Logs** shows whether Brevo received and delivered it.
- Nothing in Brevo's logs → recheck the Supabase SMTP fields (most often the username or key).
- "Blocked" / account not activated → Brevo's account review isn't finished; contact
  Brevo support.
- In spam → domain authentication (step 2) isn't complete yet.

## 7. Keep an eye on it

- Brevo → **Transactional → Statistics**: daily sends, bounces, spam reports.
- Brevo emails you near the daily limit. If the pilot gets close to 300 a day, move to a paid
  Brevo plan or another sender.
- Rotate the SMTP key if it may have leaked: generate a new one, paste it into Supabase,
  then delete the old one in Brevo.
