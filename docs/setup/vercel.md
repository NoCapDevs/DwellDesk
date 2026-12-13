# Deploying the web app to Vercel

One Vercel project serves both environments:

| Vercel environment | Git branch | Supabase project | Address |
|---|---|---|---|
| Preview (staging) | `main` and every other branch | `DwellDesk-staging` | stable staging domain on `main` (step 6) |
| Production | `production` (created at launch) | `DwellDesk-prod` | your real domain |

Merging to `main` updates staging. Prod only changes when `main` is pushed to the `production`
branch, after staging has been checked.

Variables:

| Name | Kind | Staging (Preview) | Prod (Production) |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public | staging URL | prod URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public | staging anon key | prod anon key |
| `SEND_SMS_HOOK_SECRET` | **secret**, server only | staging hook secret | prod hook secret |
| `SMS_PROVIDER` | server only | `log` | real provider (before the pilot) |

**The service_role / secret key never goes into Vercel's web project.**

## 0. Before you start

- A Vercel account signed in with GitHub.
- Plan: Vercel's free Hobby plan is for non-commercial use only. Staging on Hobby is fine
  for now; DwellDesk charges owners, so move to **Vercel Pro before the pilot**.
- The `NoCapDevs` GitHub organisation must allow the Vercel GitHub app to see the
  `DwellDesk` repo (GitHub → organisation Settings → GitHub Apps → Vercel → Repository access).

## 1. Import the repo

Vercel dashboard → **Add New… → Project** → pick `NoCapDevs/DwellDesk` → **Import**.

## 2. Project settings (on the import screen)

| Setting | Value |
|---|---|
| Project name | `dwelldesk` |
| Framework preset | Next.js |
| **Root Directory** | `apps/web` (click Edit and select it) |
| Build / Install / Output commands | leave the defaults |

Vercel finds pnpm from the root `pnpm-lock.yaml` and `packageManager` field, and builds the
shared `packages/*` because they're in the same repo.

## 3. Environment variables (on the import screen)

Add the **staging** values for now:

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://wcwmtwkmfqcmyngopfey.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | staging's anon / publishable key |

Where to find the key: Supabase → DwellDesk-staging → Project Settings → **API Keys** →
the `anon` `public` key (or the publishable key). Not `service_role`, not the secret key.

Click **Deploy**. The first build takes a few minutes.

`NEXT_PUBLIC_*` values are baked in at build time: after changing one, **redeploy**.

## 4. Point the Production environment at prod

Project → Settings → **Environment Variables**:

1. Edit both variables so they apply to **Preview** (and Development) only.
2. Add them again for **Production** only, with prod's values:
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://oldrvrlospsdyuancizz.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = prod's anon / publishable key

## 5. Make `production` the production branch

Project → Settings → **Environments → Production → Branch Tracking** → set the branch to
`production`. From now on pushes to `main` build as **Preview** deployments using the
staging variables.

Vercel requires the branch to exist first. It was created from `main` on 13 Dec 2026
(`git push origin main:production`). It only moves when you push to it again.

## 6. Give staging a stable address

Project → Settings → **Domains** → **Add Domain** → e.g. `dwelldesk-staging.vercel.app`
(or `staging.<your-domain>`) → choose **Connect to an environment: Preview** and
**Git branch: `main`** → Save.

Then trigger a staging build: Deployments → latest `main` deployment → ⋯ → **Redeploy**
(or push any commit to `main`).

## 7. Deployment protection

Vercel protects preview deployments with a Vercel login by default (Settings →
**Deployment Protection**). That's fine for the team. To demo staging to an owner on their
own phone, either share the link with a **Shareable Link** or turn protection off for
previews; staging only holds demo data.

## 8. Tell Supabase about the staging address

Supabase → DwellDesk-staging → Authentication → **URL Configuration**:
- Site URL: `https://dwelldesk-staging.vercel.app` (your staging address)
- Redirect URLs: add the same address.

Phone sign-in is off for now, so skip the SMS variables. Once it's back, set up the
**Send SMS hook** on staging: [supabase-hosted.md](supabase-hosted.md)
step 5b. Add `SEND_SMS_HOOK_SECRET` (mark it **Sensitive**) and `SMS_PROVIDER=log` for
Preview, and redeploy.

Then check staging works:
- Open the staging address on a phone: it shows the sign-in screen.
- Sign in with your own email (see [supabase-hosted.md](supabase-hosted.md) step 5 for
  email settings): the code arrives by email, and you're asked to name your PG.
- Project → Settings → Functions shows the region **Mumbai (bom1)** (set by
  `apps/web/vercel.json`, so server code runs next to the database).

## 9. Going live (before the pilot, not now)

1. Supabase org on Pro; prod phone sign-in with the real DLT SMS provider; email off.
2. Vercel on Pro; add your real domain under Domains (Production environment).
3. Supabase → DwellDesk-prod → URL Configuration: Site URL = the real domain.
4. Make sure staging is checked, then create the production branch from `main`:

   ```powershell
   git push origin main:production
   ```

5. Later releases: `git push origin main:production` again. To roll back, use Vercel →
   Deployments → a previous production deployment → **Promote** / **Instant Rollback**.
