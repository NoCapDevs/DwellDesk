# What waits on you

Everything in the build that needs a person: an account, a decision, a legal answer or a
manual check. Code can't move these forward. Written 13 Dec 2026, after roadmap items up
to 1.19 (part 1). Pilot target: **owners live by 25 Jan 2027**.

Status of the code: every Phase 1 screen is built and tested (unit, database and
end-to-end at 390px). Staging and prod databases have all migrations.

## 1. This week: unblocks the most

### Choose where the background worker runs
**Blocks:** scheduled bill creation (1.11), PDF receipts (1.13), automatic deletion of old
ID photos (1.19), message outbox, job alerts (1.20).

Until then, owners press buttons instead: **Create bills** on Rent, **Delete N ID photos**
on Privacy. Receipts are a printable page. The privacy notice promises ID photos are
deleted within 180 days of leaving; today that only happens if the owner presses the button.

What the worker needs:
- Runs Node (the `apps/worker` package) all the time, or on a schedule every few minutes.
- **In India** (all personal data stays in India), ideally Mumbai next to the database:
  for example AWS `ap-south-1`, Google Cloud `asia-south1` or Azure Central India.
- Holds the Supabase **service-role key** as a secret. It's the only place that key goes.
- Small: one PG's jobs are a few per day.

**Tell me:** the provider (and whether you've created the account). I'll then write the
worker setup guide and build the jobs.

### Check that the staging site is set up and deploying
The guide is [vercel.md](vercel.md) (steps 1–8). The foundations tasks still list "create
Vercel project" as not done, so tick off what's already in place:
- [ ] Vercel project imported, root `apps/web`, region Mumbai (`bom1`)
- [ ] Staging variables set (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
- [ ] Production branch set to `production` (step 5), so pushes to `main` only update
      **staging**
- [ ] Stable staging address (step 6), and Supabase Site URL set to it (step 8)
- [ ] The latest `main` build succeeded (Vercel → Deployments)

How changes reach users: a push to `main` rebuilds **staging** automatically. **Prod**
changes only when `main` is pushed to the `production` branch, which happens at launch
(step 9). So the receipts, privacy page and clearer sign-in messages are live on staging
after its next build, and on prod only after launch.

### Check CI on GitHub
GitHub → NoCapDevs/DwellDesk → **Actions**: the latest runs on `main` should be green
(types, lint, unit tests, coverage, database tests, end-to-end tests). I couldn't check
from here (no GitHub CLI on this machine). If a run is red, send me its link.

### Sign-in emails on staging and prod
If you saw "Too many tries" on a hosted sign-in page, the likely cause is the hourly email
cap. Supabase's built-in mailer sends only a few emails an hour, and only to project team
members.
- [ ] Custom SMTP on **staging** and **prod**: [gmail-smtp.md](gmail-smtp.md) (free, no
      domain), or [brevo-smtp.md](brevo-smtp.md) once you have a domain.
- [ ] Then Authentication → Rate Limits: emails per hour `30`.
- [ ] Email template set to the 6-digit code ([supabase-hosted.md](supabase-hosted.md)
      step 5).

The sign-in page now says which limit was hit ("wait N seconds", "try again in an hour",
or "wait 5 minutes"), and the server log records the limit, never the email.

## 2. Decisions only you can make

Each one changes how something works. Tell me the answer and I'll record it in the
roadmap's decisions log and build it.

| Question | Why it matters | Default if you don't decide |
|---|---|---|
| **Worker host** (above) | Unblocks 4 roadmap items | Owners keep pressing buttons |
| **Default billing mode**: calendar month or from the join date | First thing an owner picks in setup | Owner must choose; no default |
| **Pricing unit**: per building or per PG, bed caps per plan | Needed before subscription billing (Phase 1.1) | Not needed for the pilot |
| **Payment gateway model** (Razorpay / Cashfree, with counsel) | Phase 1.1 auto-confirmed payments | Pilot uses UPI reference + owner confirms |
| **Sign-in at launch**: email codes, or phone (SMS) with email off | [vercel.md](vercel.md) step 9 plans phone-only at launch; today everyone uses email | Email stays on |

## 3. Legal (start now, answers needed before the pilot)

- [ ] **Brief a lawyer** on ID handling (roadmap 0.4): we store an ID *type* and *one photo*,
      never ID numbers; owner-only viewing with every view recorded; photos deleted after
      a tenant leaves.
- [ ] **ID retention period:** is 180 days after leaving right? Owners can set
      30–3650 days in Building settings; the privacy notice says "within 180 days". If the
      answer differs, the notice text changes (new notice version).
- [ ] **Consent withdrawal:** what a PG must delete when a tenant asks, and what it must
      keep (rent records are financial records). This part of 1.19 waits for this answer.
- [ ] **Privacy notice text** (`apps/web/lib/privacy-notice.ts`, version `2026-12-14`):
      have it reviewed.
- [ ] **Data processing terms** between DwellDesk and each PG owner (DPA).
- [ ] **Sign-in emails via Gmail** pass through Google's servers outside India. The decision
      log says this is acceptable for the first PG only; ask whether it's acceptable at all.

## 4. Before the pilot (by 25 Jan 2027)

### Accounts and plans
- [ ] **Supabase organisation on Pro.** Free projects pause when idle and have no backups.
- [ ] **Vercel Pro.** The free Hobby plan is for non-commercial use, and DwellDesk charges owners.
- [ ] **A domain** for prod (and the Supabase prod Site URL pointed at it).

### SMS (only if phone sign-in comes back)
- [ ] **DLT registration** (roadmap 0.4): sender ID and the sign-in message template.
- [ ] **An Indian SMS provider** account; then I wire it into the Send SMS hook
      ([supabase-hosted.md](supabase-hosted.md) step 5b) and add per-phone lockout.

### Monitoring and backups (roadmap 1.20)
- [ ] **Sentry** account (errors from the web app and worker). Send me the project's DSN.
- [ ] **Uptime checks** on the prod address (any monitor that pings it every few minutes).
- [ ] **Restore drill on staging** once Supabase is on Pro: restore a backup and check the
      app works against it. I can write the checklist when you're ready.

### Manual checks
- [ ] **Joining on a slow phone** (roadmap 1.7: "under 3 minutes on a slow phone"): on a
      budget Android phone, with mobile data throttled (Chrome DevTools "Slow 4G", or a weak
      signal), time a new tenant from opening the link to "Thanks!". Tell me the time and
      anything that felt slow.
- [ ] **Building setup in under 10 minutes** (roadmap 1.3): set up a real 30-bed building on
      staging from scratch and time it.

### Launch (roadmap 1.21)
- [ ] Pilot owners' tenant lists (the **Import** screen takes a pasted sheet: room, bed,
      name, phone, join date, rent, deposit, current dues).
- [ ] Train wardens (cash entry, complaints, joining links).
- [ ] A support channel owners and wardens can reach you on.
- [ ] Go live: [vercel.md](vercel.md) step 9 (`git push origin main:production`).

## What I can do now without you

- Keep building where nothing above blocks.
- When you answer an item, tell me and I'll pick it up from this list.
