# Manual checklist: everything you do by hand

Every step that needs a person, from the start to the pilot, in order. Tick what's done and
do the rest top to bottom. Items already ticked were done by Claude and checked. The short version, with what to do
first: [your to-do list](../guides/your-to-do.md).

Two Supabase projects, both in Mumbai:

| | Supabase project | Ref | Used by |
|---|---|---|---|
| Staging | `DwellDesk-staging` | `wcwmtwkmfqcmyngopfey` | every push to `main` (Vercel Preview) |
| Prod | `DwellDesk-prod` | `oldrvrlospsdyuancizz` | the live site, from launch |

Secrets (database passwords, app passwords, keys) go only into the Supabase or Vercel
dashboards. Never into the repo or a chat.

---

## A. Accounts

- [ ] GitHub: you can open `NoCapDevs/DwellDesk`.
- [ ] Supabase account, with both projects in one organisation.
- [ ] Vercel account, signed in with GitHub.
- [ ] A separate Gmail for sending sign-in codes, e.g. `dwelldesk.app.signin@gmail.com`.
      Not your personal one.

## B. Supabase projects

- [x] `DwellDesk-staging` and `DwellDesk-prod` exist.
- [ ] Both are in **South Asia (Mumbai)**: Project Settings → General → Region. A wrong
      region can't be changed; the project would have to be recreated.
- [x] All database migrations applied to staging and prod (latest: receipts, 13 Dec 2026).
- [x] Database tests pass on staging (314 of 314).
- [ ] Staging has the demo data (one-time, optional): only if you want the demo PG there.
      See [supabase-hosted.md](supabase-hosted.md) step 4. **Never on prod.**

## C. Sign-in by email code (do on staging, then repeat on prod)

All under Supabase → the project → **Authentication**.

### C1. Providers (Sign In / Providers)
- [ ] **Email**: enabled. **Confirm email**: on.
- [ ] **Email OTP expiration**: `600` seconds. **Email OTP length**: `6`.
- [ ] **Phone**: disabled (until SMS is set up, section K).

### C2. Email templates (Emails → Templates)
Supabase sends **Confirm signup** to an address it hasn't seen before, and **Magic link** to
one it has. Both must hold the code, or people get a link instead.

For **Confirm signup**, then again for **Magic link**:
- [ ] Subject: `Your DwellDesk sign-in code`
- [ ] Body: delete everything, paste the whole of
      [`supabase/templates/sign-in-code.html`](../../supabase/templates/sign-in-code.html).
      It contains `{{ .Token }}` and **no** `{{ .ConfirmationURL }}`.
- [ ] **Save** each one (each template has its own Save button).

### C3. Sending through Gmail (Emails → SMTP Settings)
Supabase's own mailer only sends to project team members, a few an hour.
Full steps: [gmail-smtp.md](gmail-smtp.md).
- [ ] 2-Step Verification on the sending Gmail.
- [ ] An app password created (myaccount.google.com/apppasswords).
- [ ] Custom SMTP on: host `smtp.gmail.com`, port `587`, username = the Gmail address,
      password = the app password, sender name `DwellDesk`, minimum interval `60` seconds.

### C4. Rate limits (Rate Limits)
- [ ] Emails per hour `30`, sign-ups and sign-ins `20` per 5 minutes, token verifications
      `15` per 5 minutes.

### C5. Addresses (URL Configuration)
- [ ] Staging: Site URL = your staging address (section D6), and the same under Redirect
      URLs. Supabase's default is `http://localhost:3000`, which is why old links opened
      localhost.
- [ ] Prod: Site URL = your real domain, at launch (section L).

### If the email still has a link instead of a code
Look at the **subject** of the email you got:
- **"Confirm Your Signup"**: the Confirm signup template is still the default. Redo C2 for it.
- **"Your Magic Link"**: the Magic link template is still the default. Redo C2 for it.
- **"Your DwellDesk sign-in code" but still a link**: the body wasn't replaced. Open the
  template and check it has `{{ .Token }}` and no `{{ .ConfirmationURL }}`.
- Templates look right but nothing changed: you may have edited the other project. Check
  which one the site uses (Vercel → Settings → Environment Variables →
  `NEXT_PUBLIC_SUPABASE_URL`: `wcwmtwkmfqcmyngopfey` is staging, `oldrvrlospsdyuancizz`
  is prod) and fix the templates there.

Always request a **new** code after changing anything. Emails already sent don't change.

## D. Vercel: the staging site

Full steps: [vercel.md](vercel.md).
- [ ] D1. Project imported from `NoCapDevs/DwellDesk`, **Root Directory `apps/web`**.
- [ ] D2. Variables for **Preview**: `NEXT_PUBLIC_SUPABASE_URL` =
      `https://wcwmtwkmfqcmyngopfey.supabase.co`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` = staging's
      anon/publishable key (not the service_role or secret key).
- [ ] D3. Variables for **Production**: the same two with prod's values
      (`https://oldrvrlospsdyuancizz.supabase.co`, prod's anon key).
- [ ] D4. Settings → Environments → Production → Branch Tracking = `production` (the branch
      exists on GitHub; Vercel won't accept it otherwise).
- [ ] D5. Settings → Functions region shows **Mumbai (bom1)**.
- [ ] D6. A stable staging address under Domains (e.g. `dwelldesk-staging.vercel.app`, Preview,
      branch `main`). Then do C5 with it.
- [ ] D7. Deployments: the latest `main` build is **Ready**. After changing any variable,
      Redeploy.

## E. Check staging on your phone

- [ ] Open the staging address: the sign-in screen shows.
- [ ] **Create an account** → **I own or run a PG** → your email → **Send code** → an email
      with a **6-digit code** arrives within a minute (not a link; if a link, see C).
- [ ] Enter the code → **Almost there**: your name, PG name, area and city → the five setup steps open
      (Your PG, rent rules, rooms and rent, wardens, Go live). Go live → your dashboard.
- [ ] Add a building (Building tab), a room and beds.
- [ ] Add a warden (Staff) by name and email. They open the site, **Sign in** with that
      email, see "<your name> added you as warden", then only their PG.
- [ ] Copy a joining link from a free bed, open it on another phone, fill it in with a
      test ID photo until it says "Thanks!", then approve it as the owner.
- [ ] Rent → Create bills → record a payment → open its receipt.

## F. GitHub CI

- [ ] GitHub → `NoCapDevs/DwellDesk` → **Actions**: the latest run on `main` is green. If red,
      send Claude the run's link.

## G. Decisions only you can make

Tell Claude each answer; it gets recorded and built.

- [ ] **Where the background worker runs.** Unblocks scheduled bills, PDF receipts,
      automatic deletion of old ID photos and job alerts. Needs: in India (ideally Mumbai,
      e.g. AWS `ap-south-1`, Google Cloud `asia-south1`, Azure Central India), runs Node,
      holds the Supabase service-role key as a secret, small. Until then owners press
      **Create bills** and **Delete ID photos** themselves.
- [ ] **Sign-in at launch**: keep email codes, or switch to phone (SMS) codes (needs K).
- [ ] **Pricing**: per building or per PG; bed limits per plan (needed for Phase 1.1, not the
      pilot).
- [ ] **Online payments** (Razorpay or Cashfree, with a lawyer): Phase 1.1. The pilot keeps
      proof only: residents pay the PG directly, and the owner approves what was sent.

## H. Legal (start now, answers before the pilot)

- [ ] Brief a lawyer on ID handling: we keep the ID type and one photo, never the number;
      only the owner sees it, and every view is recorded; photos are deleted after the tenant
      leaves.
- [ ] Is **180 days** after leaving the right time to keep ID photos? (Owners can change it
      per building.)
- [ ] When a tenant withdraws consent: what must be deleted and what kept (rent records
      are financial records). This part of privacy waits on the answer.
- [ ] Review the privacy notice text (`apps/web/lib/privacy-notice.ts`). It now has a line about WhatsApp, and must be
      read **before** the next update of the live site.
- [ ] Data processing terms between DwellDesk and each PG owner.
- [ ] Is sending sign-in codes through Gmail (servers outside India) acceptable?

## I. Accounts and plans before the pilot

- [ ] **Supabase organisation on Pro**: free projects pause when idle and have no backups.
- [ ] **Vercel Pro**: the free plan is for non-commercial use.
- [ ] **A domain** for the live site.
- [ ] Prod sign-in emails: section C done on **prod** too (templates, Gmail SMTP, limits).

## J. Monitoring and backups

- [ ] A **Sentry** account; send Claude the project's DSN.
- [ ] An **uptime monitor** pinging the live address every few minutes.
- [ ] A **restore drill** on staging once on Pro: restore a backup and check the app works.

## K. SMS and WhatsApp

Residents sign in with their mobile number or email. Until SMS is live they use email.

- [ ] DLT registration: sender ID and the sign-in message template.
- [ ] An Indian SMS provider account; then Claude wires it in
      ([supabase-hosted.md](supabase-hosted.md) step 5b).

**WhatsApp** is built and waits for these. Steps: [whatsapp.md](whatsapp.md). What happens when:
[whatsapp-release.md](whatsapp-release.md).

To test on staging:

- [ ] A public **privacy page**. Meta asks for its address before an app can go live. Give Claude the lawyer's text,
      the business's name and a contact address.
- [ ] The Meta app `DwellDesk staging` with the free test number, and its keys in Vercel and Supabase.
- [ ] A **second mailbox** for alert emails, not the one that sends sign-in codes.
- [ ] Founders sign in on staging once; then add them.
- [ ] **100 real messages** from owners and wardens, in their own words, without phone numbers and with names changed.
- [ ] Three owners try connecting. Look at it on an Android phone and an iPhone.

For real PGs:

- [ ] A new SIM for DwellDesk's number, the WhatsApp account **in INR** with a payment method, and business
      verification (company documents; it can take weeks).
- [ ] The final web address, then the sixteen templates to Meta.
- [ ] Choose the trial PGs.

## L. Timing checks and launch (pilot target 25 Jan 2027)

- [ ] On a budget Android phone with slow mobile data, a new tenant goes from opening the
      joining link to "Thanks!" in **under 3 minutes**.
- [ ] Setting up a real 30-bed building from scratch takes **under 10 minutes**.
- [ ] Pilot owners' tenant lists ready (Import screen: room, bed, name, phone, join date,
      rent, deposit, current dues).
- [ ] Wardens trained: cash entry, complaints, joining links.
- [ ] A support number or chat for owners and wardens.
- [ ] Prod Site URL (C5) set to the domain; domain added in Vercel for Production.
- [ ] Go live: `git push origin main:production` ([vercel.md](vercel.md) step 9).
