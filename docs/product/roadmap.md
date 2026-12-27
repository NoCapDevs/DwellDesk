# Roadmap

> Build in this order. Each item becomes one feature spec in `docs/specs/<yyyy-mm-dd>-<slug>/` before code is written. Tick the box when the item meets its "Done when" and the Definition of Done below.

**Target:** Phase 1 live for pilot owners by **25 Jan 2027**, so they run the February rent cycle (25 Jan – 5 Feb) in DwellDesk.

**V1 is one tight loop:** owner registers → residents join through links → owner/warden checks them → monthly rent and cash → repairs. Plus one bed-filling hook (desk QR enquiries + notice → message past enquiries and ask for referrals). Everything else waits until 5 PGs use this daily.

## Definition of Done (every item)

- Spec and tasks written and approved before coding
- Code, migrations and tests merged; CI green (types, lint, unit, pgTAP, e2e where listed)
- RLS tests added for any new table; no cross-org leak
- Domain rules in `mission.md` still hold
- Works on a 390px-wide phone and full width on desktop; plain-language copy
- Every screen shows the user's next step (one main action; waiting states say who and how long)
- Audit log entries for any sensitive action
- Deployed to staging and demoed with the seeded data

---

## Phase 0 — Foundations (week of 16 Dec)

- [ ] **0.1 Repo and tooling.** Monorepo per `techstack.md`, strict TS, lint, Vitest, Playwright, CI pipeline, Vercel preview deploys.
  *Done when:* an empty app deploys to staging from `main`.
- [ ] **0.2 Supabase projects.** dev/staging/prod in Mumbai; local Supabase; migrations and type generation wired up.
  *Done when:* `pnpm db:migrate` and `pnpm db:types` work locally and in CI.
- [ ] **0.3 Design tokens and shell.** Design Lock V4: cream #FFF9F0 / #FBF8F3, ink #16181D, terracotta #F27438 (button text on #C4501A), mint #9CE0D8, cobalt #5865F2, mustard #F6C343; Space Grotesk + Plus Jakarta Sans; wordmark "dwelldesk" with the terracotta lintel over "ll"; header with wordmark + PG name + location; desktop sidebar / mobile bottom nav; sheet and toast components. Reference files: [*DwellDesk Prototype V4.html*](../design/DwellDesk%20Prototype%20V4.html) (owner, warden, resident links) and *DwellDesk QR Enquiry.html* (desk QR).
  *Done when:* the shell renders full width on desktop and fits a phone, for owner, warden and resident areas.
- [ ] **0.4 External setup (non-code).** Transactional email provider (owner/warden codes); SMS DLT registration for resident OTPs; WhatsApp Business account verification started (needed for 1.15); lawyer briefed on ID handling and DPA terms.

## Phase 1 — Pilot

### Accounts and access
- [ ] **1.1 Sign in and create an account.** Welcome: **Sign in** · **Create an account**. Sign in = one field (email or mobile) + 6-digit code; the account decides where you land (never a role picked on screen). Create an account › "Who are you?": **Owner** → email + code → name, PG name, area → setup; **Warden** → "No sign-up; your owner adds your email" → sign in; **Resident** → "Your PG sends you a link". Owners and wardens use email; residents use mobile or email. Existing login used to sign up → "Sign in instead".
  *Done when:* e2e test per path; an email already registered can't create a second account; OTP rate limits work; pgTAP proves PG A can't read PG B.
- [ ] **1.2 Owners, PGs and wardens.** One owner account per PG; one account can hold many PGs (master owner, property switcher, "Add a PG"). Owner adds a warden by **name + email + PG**; warden's first sign-in shows "Rajesh added you as warden at Oakwood Hostel" and what they can do. "Not signed in yet" badge until then. Remove in one tap; access ends at once. No co-owner, property-owner or joining-code roles in v1.
  *Done when:* a warden sees only their PG; a removed warden is signed out within a minute; wardens never see money totals or ID photos.

### Registering a PG (short)
- [ ] **1.3 Setup in five steps.** ① PG name, area, type → ② rent rules (due day, deposit, notice, lock-in, late fee) → ③ floors, rooms per floor, beds per room, **standard rent per sharing type** → ④ wardens by email **or** tick "I manage the PG myself" → ⑤ summary + "what happens next" → Go live. App stays hidden until live. Room amenities are **not** asked here.
  *Done when:* a 30-bed PG goes live in under 10 minutes on a phone.
- [ ] **1.4 Bed board.** Bed status from assignments; owner room map by floor with filters (empty, leaving, rent due, maintenance); room amenities shown once saved.
  *Done when:* status is correct for every combination of assignment and tenancy state.

### Residents
- [ ] **1.5 Tenancy model.** `tenants`, `tenancies`, `bed_assignments` with exclusion constraint, `tenancy_terms`, `room_amenities`.
  *Done when:* double-booking a bed fails at the DB; rent changes create new terms.
- [ ] **1.6 Existing residents: one link, check and lock.** After go-live the owner gets **one residents' link** (WhatsApp group message + printable poster; shows only this PG's rooms; closes after 10 days or when locked).
  - Resident opens it → website → **sign in or create account first** (mobile or email + code) → pick floor, room and bed from the real layout (taken beds disabled) → about you → family contact → ID photo → house rules + consent → "Sent to your warden".
  - **Residents never enter rent, deposit or dues.** Each submission lands in **Existing residents › Waiting for you** for the owner or warden, who fills **rent** (prefilled from the room's standard), **deposit held** (prefilled from the rule) and **"this month already paid"**, then taps **Confirm**. "Not living here" rejects it.
  - **Room board** during this week: confirmed (mint), waiting (mustard), not filled (grey hatched), empty. "Remind the group" message; per grey bed **Add** (warden enters name, phone, rent, deposit, paid) or **Empty**.
  - **Lock resident list** (owner only, disabled while anything is waiting): confirmed residents become active tenancies with opening balances; unpaid → this month due; grey beds → vacant; link closes. No Excel import, no old payment history.
  *Done when:* a 60-bed pilot PG is fully confirmed and locked in one week, with under 15 minutes of the owner's own time; two claims on one bed are blocked.
- [ ] **1.7 New tenants: bed joining link.** Warden or owner picks an empty bed → rent and deposit prefilled from standard → move-in date → room amenities (pick once, saved for the room) → optional name and mobile → **Create joining link** → WhatsApp share. Bed shows "Link sent · held" for 48 hours.
  - Tenant opens it → website landing with the **fixed terms first** (rent, deposit, move-in, notice, lock-in, amenities) → sign in or create account → about you → family → ID → rules + consent → "You're in" with next steps → their resident page.
  - **Approval rule (changed 26 Dec 2026):** everyone who joins through a link waits for the owner: **Approve / Flag**. They still move in, and bills run. A standard rent is billed as agreed; a different rent is billed at the standard until the owner approves. A flagged person can be approved later.
  *Done when:* a new tenant finishes in under 3 minutes on a slow phone; the e2e test "warden discount → owner flag" passes.
- [ ] **1.8 ID upload pipeline.** One-time upload URL, type/size checks, re-encode, private storage, owner-only 5-minute view with audit. Photo only, never the number.
  *Done when:* a warden can't fetch an ID by any route; every view is logged.

### Enquiries and filling beds
- [ ] **1.9 Desk QR enquiry page (no account).** QR opens a mobile page for that PG: building, free beds per room type with rent and amenities, what's included, rules, area. "I'm interested" → name, mobile, room type, move-in month, best time to visit, **WhatsApp opt-in for bed alerts**. Lands in the owner's **Enquiries** (New → Visit fixed → Visited → Link sent → Moved in); "Send a joining link" from a visited enquiry prefills 1.7.
  *Done when:* an enquiry takes under 60 seconds; opt-in is stored with time and wording.
- [ ] **1.10 Fill this bed.** When a resident gives notice, the owner home shows the bed with **Fill this bed**: message matching opted-in enquiries ("A 2-share opens on 1 Jan…") and/or ask current residents for a referral (reward picker, e.g. ₹1,000 off next month). These are the only marketing messages.
  *Done when:* messages go only to opted-in people and each send is logged.

### Money
- [ ] **1.11 Billing engine (core).** Pro-rata, calendar month, term and assignment splits, rounding, late-fee rule; opening balances from 1.6. Pure functions in `packages/core`.
  *Done when:* property tests pass; 95% branch coverage.
- [ ] **1.12 Invoice generation job.** Daily idempotent job; one-off charges (e.g. electricity added by hand); dry-run preview for owners.
  *Done when:* running the job twice creates no duplicates; a sample month reconciles to the rupee.
- [ ] **1.13 Rent proof.** Residents pay at the desk; DwellDesk keeps the proof. Resident sends a screenshot; warden records cash, full or part; owner approves or flags; two times on every payment; one receipt. [Spec](../specs/2026-12-27-rent-proof/spec.md).
  *Done when:* e2e "bill → screenshot → approve", "warden cash → owner approve" and "part cash + screenshot → one request" pass.
- [ ] **1.14 Receipts.** PDF on confirmation; on the resident page.

### Notifications and daily use
- [ ] **1.15 WhatsApp alerts with quick buttons.** Owner: approve rate, confirm cash, who's overdue, complaint escalations. Resident: rent due, receipt, link confirmed. Every button updates the same record as the website. No ID photos over WhatsApp.
- [ ] **1.16 Resident page.** Rent due, send payment proof, receipts, raise complaint, give notice (code step-up).
- [ ] **1.17 Complaints.** Resident raises; warden updates (open → fixing → fixed); resident can reopen within 3 days; owner sees ones over 48 hours.
- [ ] **1.18 Notice and move-out.** Notice with lock-in check → triggers 1.10; deposit ledger; settlement; refund record; bed freed.
- [ ] **1.19 Owner home.** Residents-week card while joining; then "Needs your decision", month collection, opening beds with Fill this bed, wardens.

### Readiness
- [ ] **1.20 Privacy operations.** Retention (ID images deleted 6 months after move-out, configurable), consent withdrawal, owner data export.
- [ ] **1.21 Observability and backups.** Sentry, uptime, job and outbox alerts, restore drill.
- [ ] **1.22 Pilot launch.** 3–5 pilot owners through 1.3 → 1.6 with us beside them; warden training; support channel.
  *Done when:* pilot owners live by 25 Jan 2027.

### WhatsApp assistant pilot (added 20 Dec 2026)
- [ ] **1.23 WhatsApp assistant, all PGs.** The owner and one chosen warden per PG get six answers and three actions; nine automatic messages. Fixed rules, no AI. 14 tasks: [`dwelldesk-whatsapp-assistant.md`](../specs/dwelldesk-whatsapp-assistant.md).
  *Done when:* released to all PGs (planned 2 Mar 2027).

## Phase 1.1 — After the pilot (Feb–Apr 2027)

- [ ] DwellDesk subscription: flat monthly price per PG in size tiers (e.g. up to 50 beds / 50–150 / 150+), trial handling
- [ ] Payment gateway on the owner's account; auto-confirmation
- [ ] Deeper WhatsApp automation (more actions inside the chat)
- [ ] Electricity sub-meter readings and split per bed
- [ ] Room transfer in the UI
- [ ] Tenant moving to another PG (login and basic profile carry over)
- [ ] Property transfer and account recovery (support-assisted first)
- [ ] Public PG search (listed only after the PG's first residents are confirmed)

## Phase 2 — Later

- [ ] Insights: vacancy loss, overdue trends, occupancy forecast
- [ ] AI assistant and Hindi/Hinglish voice notes (read-only, exact numbers from the database)
- [ ] Success fee when DwellDesk fills a bed (once referrals and QR leads are measurable)
- [ ] Hindi and regional languages; rent agreement e-sign

## Decisions log

Newest first.

| Date | Decision | Why |
|---|---|---|
| 2026-12-27 | DwellDesk keeps proof of rent and takes no payments: no UPI ID, pay link, payment QR or reference number. Payments are decided on the web, not by a WhatsApp button. The cash handover report is retired | Owner decision; the owner must see the screenshot before approving |
| 2026-12-27 | Payment screenshots are deleted with the ID photo, on the same date and with the same button. The payment and its times stay | Owner decision; one date to explain and to keep |
| 2026-12-27 | `pdf-lib`, `@pdf-lib/fontkit` and Noto Sans added for the tenant details PDF | Owner decision; an uploaded PDF must keep all its pages |
| 2026-12-26 | Everyone who joins through a bed link waits for the owner (Approve / Flag); they still move in and bills run. Replaces "standard rent needs no approval" of 2026-12-18 | The WhatsApp plan asks for it: the owner knows every new resident |
| 2026-12-26 | Wardens see how much rent each resident owes, on the web and on WhatsApp, but no total | Owner decision; they are the ones who ask residents for it. Bills, balances and past payments stay closed to them |
| 2026-12-26 | No alert may be missed: WhatsApp alerts are tried until delivered or dealt with, and undelivered ones show on the home page. A rare repeated alert is accepted | Owner decision |
| 2026-12-26 | WhatsApp background work runs in the web app, woken each minute by Supabase's scheduler (`pg_cron` + `pg_net`) when something is due; no always-on worker for now | Owner decision; no new server or cost, replies are still sent straight away. Revisit after the 500-PG load test (task 13) |
| 2026-12-26 | WhatsApp assistant for any number of PGs, by fixed rules with no AI model; one owner and one owner-chosen warden per PG; replaces the 2-PG AI pilot | Owner plan; no resident data goes to an AI company |
| 2026-12-26 | WhatsApp runs as a normal paid API: no monthly caps, templates allowed, Meta Cloud API directly (no provider in between) | Owner decision; about ₹0.115 a message, and DwellDesk can message first |
| 2026-12-20 | WhatsApp assistant pilot (2 PGs, owner + one warden each) pulled forward from Phase 2; Cloudflare hosting move on hold | Owner decision; builds on the web app, read-only first, ₹0 for WhatsApp |
| 2026-12-19 | An account is a membership (later also a resident's linked stay), not a sign-in identity. A code sent to an unknown email still creates an identity, which sees "No account for this login"; "You already have an account" is shown after the code, never before | Invited wardens can sign in the first time; nobody can find out whether an email has an account without receiving its code |
| 2026-12-18 | Existing residents join through one link and fill their own details; the owner/warden adds rent, deposit and "paid this month", confirms each, then the owner locks the list | Most owners keep paper registers, not Excel. Typing becomes ticking |
| 2026-12-18 | Residents never type money amounts | Removes disputes and wrong opening balances |
| 2026-12-18 | New tenants join through a bed link with terms fixed by the warden/owner; standard rent needs no approval, a different rent goes to the owner (Approve rate / Flag) | Kills "you promised ₹8,500" disputes and unauthorised discounts |
| 2026-12-18 | Desk QR is for enquiries only; "I'm moving in" removed | Keeps leads separate from onboarding; no random sign-ups in the queue |
| 2026-12-18 | Owner signs up with email; one owner account per PG, one account can hold many PGs; no DwellDesk call before going live | Shorter registration; fake-PG risk handled by keeping public search for later |
| 2026-12-18 | Wardens are added by the owner with their email; no joining codes; or "I manage the PG myself" | Simplest safe way; owner controls access |
| 2026-12-18 | Room amenities are added when the first joining link for that room is made | Keeps setup short |
| 2026-12-18 | WhatsApp = alerts and quick buttons; website = system of record; no ID photos over WhatsApp | Owners live in WhatsApp, but setup and records need a screen |
| 2026-12-18 | Bed-filling hook in V1 (notice → opted-in enquiries + referral ask) | Owners pay for filled beds, not reminders |
| 2026-12-20 | Desk QR drawn by a small pure QR encoder in `packages/core` (byte mode, level M, versions 1–10), tested against ISO reference values | Techstack rule: no new dependency without a proposal; same approach as the ID metadata stripper |
| 2026-12-18 | Pricing: flat monthly per PG in size tiers | Easy to say yes to; grows with bigger PGs |
| 2026-12-18 | AI/voice and success fee moved to Phase 2 | Freeze V1 to one loop |
| 2026-12-15 | Until the worker exists, the owner deletes due ID photos with one button on Privacy (home shows a to-do); the database decides what is due and only lets Storage remove a file while it is stamped for deletion | Same pattern as "Create bills"; Supabase blocks deleting storage rows in SQL, so the Storage API does it with the owner's session |
| 2026-12-15 | Receipts are a printable page (no PDF library) until the worker exists; a database trigger numbers them per building (R-0001…) on every confirmation; insert-only; a payment later marked not received shows its receipt as cancelled | Tenants get receipts now; no confirm path can skip one; numbers are never reused |
| 2026-12-14 | ID files: type checked by first bytes, metadata (EXIF/GPS/XMP/text) stripped by a pure function in `packages/core`; photos re-encoded on the phone. No image library | Techstack rule: no new dependency without a proposal; keeps the web app free of native modules |
| 2026-12-14 | The server uploads ID files with the anon key into a one-time slot the database issues; the owner can sign a 5-minute link only after logging the view | The service key never reaches the web app; every ID view is audited by construction |
| 2026-12-14 | A deposit agreed at approval is a "Security deposit" bill paid like rent; deposit held = ledger + paid deposit bills; an unpaid deposit is cancelled at move-out | Tenants pay it by UPI with the same flow; settlement stays correct |
| 2026-12-14 | A first, part-month bill is never due before the stay starts | A mid-month joiner was due on the 5th before joining and would get a late fee at once |
| 2026-12-13 | Bills are created by the owner pressing “Create bills” (idempotent, adds late fees too), not by a scheduled worker, until worker hosting is chosen; payments are applied oldest bill first by a view instead of stored allocation rows | Zero cost; the service-role key stays out of apps/web; no allocation rows to keep in step when a payment is later rejected |
| 2026-12-14 | ~~Sign in · Create an account with owner phone-call verification and warden joining codes~~ | Replaced on 18 Dec |
| 2026-12-14 | Setup is a switch-over with opening balances, not history | Wrong opening numbers cost trust |
| 2026-12-12 | Zero cost until the first PG is live: no domain; sign-in emails via a dedicated Gmail (app password) over SMTP; Vercel Hobby on `*.vercel.app`; Supabase free plan | Make the product work for one PG before spending; revisit Supabase Pro (backups), domain and India-hosted email before more owners join |
| 2026-12-12 | Email only for now: phone sign-in switched off (kept behind `PHONE_SIGN_IN_ENABLED`) until a real SMS provider is live | Owner wants everyone to sign up by email for now |
| 2026-12-12 | Staff can also sign in with an emailed 6-digit code, and owners can invite wardens by email, until a real SMS provider is set up; phone stays | No SMS provider yet; email codes need no DLT |
| 2026-12-12 | Staff sign-in codes go through a Supabase Send SMS hook in `apps/web` (any Indian provider); Firebase Auth rejected | Firebase Auth has no India data residency and would mean rebuilding sign-in and RLS |
| 2026-12-11 | Dev runs on local Supabase only; hosted projects are staging + prod in one org; org moves to Supabase Pro before the pilot | Free plan allows 2 projects, pauses idle projects and has no backups (needed for 1.20) |
| 2026-12-10 | SMS DLT registration deferred; staff sign-in uses Supabase test phone numbers until a provider is set up | Unblock build; real SMS needed before pilot launch (1.21) |
| 2026-12-09 | Gateway and AI assistant out of Phase 1 | Pilot date; not enough data for AI |
| 2026-12-09 | No ID numbers stored, masked or full | Aadhaar Data Vault rules cover masked numbers |
| 2026-12-09 | Modular monolith on Next.js + Supabase (Mumbai) | Small team, low load, data residency |

## Open questions

- [ ] Wardens without email: allow mobile + code as well?
- [ ] Residents' link: how long it stays open (10 days suggested) and who can reopen it
- [ ] Size tiers and prices for the flat monthly plan
- [ ] When public search launches and what makes a PG listable
- [ ] Can wardens see residents' phone numbers? (needed for daily calls)
- [ ] ID retention period: legal opinion
- [ ] App icon now that there is no separate symbol
- [ ] Worker hosting provider (scheduled bills, PDF receipts, ID deletion, outbox)
