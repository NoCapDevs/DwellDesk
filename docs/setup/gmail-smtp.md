# Sign-in emails from a Gmail account (free, no domain)

For the first PG: no domain, no cost. Supabase sends sign-in codes through a dedicated Gmail
account using an **app password**. Google delivers it, so it reaches inboxes without any DNS
setup. Move to [Brevo](brevo-smtp.md) or Amazon SES once you have a domain.

Limits and caveats:
- Gmail allows about **500 emails a day**. One PG with a few staff uses a handful.
- Emails come from `dwelldesk.app.signin@gmail.com` (or whatever you name it), not a
  branded address.
- Google may pause an account that suddenly sends a lot; at one PG's volume that won't happen.
- Each email (address + code) goes through Google's servers, outside India. Fine for the
  first PG; revisit before more owners join (decision log 2026-12-12).

## 1. Create a separate Gmail account

Don't use your personal Gmail: if the app password leaks, only this account is exposed.
Create e.g. `dwelldesk.app.signin@gmail.com`.

## 2. Turn on 2-Step Verification

Google Account → **Security** → **2-Step Verification** → turn on (phone number or
authenticator app). App passwords need it.

## 3. Create an app password

Google Account → search **App passwords** (or visit myaccount.google.com/apppasswords) →
name it `supabase` → **Create**. Google shows a 16-character password once. Copy it.
It's a secret: don't put it in the repo or a chat.

## 4. Connect it to Supabase

Supabase → your project → **Authentication → Emails → SMTP Settings** → **Enable custom
SMTP**:

| Field | Value |
|---|---|
| Sender email | the Gmail address from step 1 |
| Sender name | `DwellDesk` |
| Host | `smtp.gmail.com` |
| Port | `587` |
| Username | the Gmail address from step 1 |
| Password | the app password from step 3 (no spaces) |
| Minimum interval between emails | `60` seconds |

Save. Then **Authentication → Rate Limits** → emails sent per hour: `30`.

Also make sure [supabase-hosted.md](supabase-hosted.md) step 5 is done: Email on, Phone off,
the code-only templates.

## 5. Test

1. On the site, enter an address that isn't a Supabase team member (e.g. your personal
   Gmail) → **Send code**.
2. "Your DwellDesk sign-in code" arrives within a minute from `DwellDesk <…@gmail.com>`.
3. Enter the code: a new address is asked to name its PG.

If nothing arrives:
- The sending Gmail's **Sent** folder shows whether Google sent it.
- Not in Sent → recheck username and app password in Supabase.
- Google "suspicious sign-in" email on the sending account → confirm it was you.

## If the app password leaks

Google Account → App passwords → delete it, create a new one, paste it into Supabase.
