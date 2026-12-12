# Linking a hosted Supabase project

How to connect the hosted Supabase projects (staging and prod) to this repo and apply the
migrations. Development uses local Supabase (`pnpm db:start`); there is no hosted dev project.

## Environments

| Environment | Where | Ref | Demo seed | Test phone numbers | SMS provider |
|---|---|---|---|---|---|
| dev | **local Docker** (`pnpm db:start`) | — | yes | yes (`supabase/config.jsonc`) | local placeholder |
| staging | `DwellDesk-staging` | `wcwmtwkmfqcmyngopfey` | yes (demo org) | yes | placeholder until DLT is done |
| prod | `DwellDesk-prod` | `oldrvrlospsdyuancizz` | **never** | **never** | real DLT-registered provider before the pilot |

Staging and prod are in the same Supabase organisation, both in **Mumbai (`ap-south-1`)**.
The organisation must be on **Pro before the pilot** (free projects pause when idle and have
no backups). Migrations always go local → staging → prod, and prod only after staging has
been checked.

You can target a project by ref without changing the link:
`pnpm exec supabase db push --dry-run --remote=<ref>`.

The CLI links this folder to **one project at a time**. Switching is just linking again
(step 3 with a different ref). Before any `db push`, check which project is linked:

```powershell
Get-Content supabase/.temp/project-ref
```

## 1. Check the region

Dashboard → Project Settings → General → **Region must be South Asia (Mumbai), `ap-south-1`**.
All personal data must stay in India. A project's region can't be changed later, so if it's
wrong, delete the project and create a new one in Mumbai.

## 2. Find the project ref

It's in the dashboard URL: `https://supabase.com/dashboard/project/<project-ref>`
(about 20 lowercase letters). Also in Project Settings → General → Reference ID.

## 3. Log in and link (run from the repo root)

```powershell
pnpm exec supabase login
```

Opens the browser to approve the CLI with your Supabase account.

```powershell
pnpm exec supabase link --project-ref <project-ref>
```

Asks for the **database password** you set when creating the project
(reset it under Project Settings → Database if you've lost it). Type it yourself; never put
it in the repo or a chat.

## 4. Apply the migrations

Preview first. It should list the files in `supabase/migrations/`:

```powershell
pnpm exec supabase db push --dry-run
```

Then apply:

```powershell
pnpm exec supabase db push
```

- On **staging**, apply with `pnpm exec supabase db push --include-seed` the first
  time, to create the demo org (2 buildings, 60 beds, demo owner and warden).
- **Never** add `--include-seed` on prod. The seed creates demo users and a demo PG.
- **Never run `supabase config push`.** `supabase/config.jsonc` holds local-only
  settings (a placeholder SMS provider and test codes) that must not reach a hosted project.
  Hosted auth settings are set in the dashboard (step 5).

Check the types match: `pnpm exec supabase gen types typescript --linked --schema public`
should produce the same tables as `packages/db/src/database.types.ts`.

## 5. Auth settings (dashboard)

Authentication → Sign In / Providers:
- **Phone: disabled for now.** Everyone signs up and signs in by email until a real SMS
  provider is set up (decision 2026-12-12). When phone comes back: enable it, set up the
  Send SMS hook (step 5b), and add test numbers on staging only (e.g. `919999900001=123456`).
- **Email: enabled**, with **Confirm email** on. Everyone signs in with an emailed 6-digit
  code ([spec](../specs/2026-12-12-email-sign-in/spec.md)). Set **Email OTP expiration**
  to 600 seconds and OTP length to 6.
- Authentication → **Emails → Templates**: for both **Confirm signup** and **Magic link**,
  set the subject to `Your DwellDesk sign-in code` and paste the body of
  `supabase/templates/sign-in-code.html`. It must contain `{{ .Token }}` (the code) and
  no link.
- Authentication → **Emails → SMTP Settings**: Supabase's built-in mailer only sends to
  your project's team members, a few per hour. That's enough for the team on staging.
  For anyone else (wardens, pilot owners, and always on prod) turn on **custom SMTP**:
  free with no domain: [gmail-smtp.md](gmail-smtp.md); with your own domain:
  [brevo-smtp.md](brevo-smtp.md). Amazon SES in Mumbai
  or Zoho Mail work the same way. Sender: `DwellDesk <no-reply@your-domain>`.
- Rate limits (Authentication → Rate Limits): token verifications 15 per 5 minutes,
  sign-ups/sign-ins 20 per 5 minutes, SMS 30 per hour, emails 30 per hour (needs custom SMTP).

Authentication → URL Configuration: set **Site URL** to the staging web address once
Vercel is set up.

## 5b. Send SMS hook (dashboard), only once phone sign-in is back

Spec: [docs/specs/2026-12-12-sms-hook/spec.md](../specs/2026-12-12-sms-hook/spec.md).
Do this after the web app is deployed ([vercel.md](vercel.md)).

Authentication → **Hooks** → **Send SMS** → Add hook → **HTTPS**:
- URL: `https://<web address>/api/hooks/send-sms`
  - staging behind Vercel Deployment Protection: add
    `?x-vercel-protection-bypass=<bypass secret>` (Vercel → Settings → Deployment
    Protection → Protection Bypass for Automation).
- Click **Generate secret**, copy it (`v1,whsec_…`), save the hook.
- Put that secret in Vercel as `SEND_SMS_HOOK_SECRET` for the matching environment and
  redeploy. Staging and prod each get their own secret.

Staging uses `SMS_PROVIDER=log`: the code appears in Vercel → Logs as
`[sms:log] code for +91•••••43210: 123456`, so anyone with log access can sign in to
staging with any number. Prod refuses `log`; it needs the real provider.

## 6. Point the app at it

Project Settings → API (or Data API): copy the **Project URL** and the **anon / publishable key**.
Set them in Vercel (staging environment) as:

```
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
```

The **service_role / secret key** never goes into `apps/web` or Vercel's web environment.
It's only for the worker (later roadmap items).

## 7. First owner on staging

Sign in on the staging site with your own email (a project team member's address, unless
custom SMTP is set up). You'll be asked for your PG's name, which creates the org with you
as owner. The seeded demo staff (`owner@sunrise.test`, `warden@sunrise.test`) can't receive
email on hosted projects; they're for local development.
