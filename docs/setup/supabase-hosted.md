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
- **Phone: enabled.** Supabase requires an SMS provider before it sends any code, even to
  test numbers. On **staging**, until the DLT-registered provider exists, use test
  numbers only (prod gets no test numbers, ever):
  - add **Test phone numbers and OTPs**, e.g. `919999900001=123456` (numbers without `+`),
  - fill in a provider so the setting saves (real SMS won't work until a real provider is set up).
- **Email: disabled.** Staff sign in with phone only.
- Rate limits (Authentication → Rate Limits): token verifications 15 per 5 minutes,
  sign-ups/sign-ins 20 per 5 minutes, SMS 30 per hour.

Authentication → URL Configuration: set **Site URL** to the staging web address once
Vercel is set up.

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

Sign in on the staging site with a test number. You'll be asked for your PG's name, which
creates the org with you as owner.
