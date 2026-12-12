# Spec: Email sign-in codes for staff

Status: **Draft — awaiting owner approval** · 2026-12-12

## Goal
Until a real SMS provider is set up, owners and wardens can sign in with a 6-digit code sent
to their **email**. Phone sign-in stays as it is (test numbers now, real SMS later); both
methods live side by side (decision 2026-12-12).

## Update 2026-12-12: email only for now
Phone sign-in is switched **off**: everyone signs up and signs in with an emailed code, and
wardens are invited by email. Phone code stays behind `PHONE_SIGN_IN_ENABLED`
(`apps/web/lib/auth-config.ts`) and Auth's phone provider; both come back on together once
a real SMS provider is live. Demo staff: `owner@sunrise.test`, `warden@sunrise.test`.

## Sign-in
- `/login` shows the phone form with a **"Use email instead"** link (and back:
  "Use mobile number instead").
- Email step 1: "Your email" → **Send code**. Step 2: "Enter the 6-digit code sent to
  name@example.com" → **Sign in**. Same "Change", "Send again in 60s" and error messages as phone.
- Supabase Auth email OTP: `signInWithOtp({ email })` then `verifyOtp({ type: 'email' })`.
  New emails get an account (first login → "What's your PG called?", as with phone).
- The email only ever contains the code (no magic link), so nothing to click in a mail app
  that opens the wrong browser.

## Warden invites
- "Add warden" asks **how they'll sign in**: Mobile number or Email.
- `invite_staff_email(org, email, buildings)`: same rules as `invite_staff` (owner only, at
  least one building of this org, not already on staff, re-invite replaces the old one).
- `accept_staff_invites()` (runs after every sign-in) matches pending invites by the user's
  phone **or confirmed email**.
- Staff list and pending invites show the email when there's no phone.

## Data
- `staff_invites.phone` becomes nullable; new `email` (lower-case); exactly one of the two.
  One pending invite per org + email.
- `profiles.email` (copied from Auth at sign-up, lower-case) so owners see wardens' emails.
- `staff_list` view gains `email`.
- Email addresses are personal data like phone numbers: same RLS (owners of the org only).

## Email delivery
- Local: Supabase's Mailpit at http://127.0.0.1:54324 shows every email.
- Hosted: Supabase's built-in mailer only sends to the project's team members and a few per
  hour. Staging can use it for the team; **anyone else needs custom SMTP** (Brevo, Amazon SES
  Mumbai, Zoho, etc.) set in Auth → SMTP Settings.
- Template "Your DwellDesk sign-in code" with `{{ .Token }}` for both the
  confirm-signup and magic-link emails (new and returning users).

## Limits
Code valid 10 minutes; one email per address per 60 s; Auth `email_sent` per hour.

## Out of scope
Passwords; changing a staff member's email; email for tenants.

## Done when
- pgTAP: email invite rules, cross-org, accept by confirmed email only, profile email.
- Browser: sign in with a new email via Mailpit; owner invites a warden by email; the warden
  signs in with that email and lands in their building.
- Typecheck, lint, unit tests, build, pgTAP all pass.
