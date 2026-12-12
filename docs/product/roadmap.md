# Roadmap

> Build in this order. Each item becomes one feature spec in `docs/specs/<yyyy-mm-dd>-<slug>/` before code is written. Tick the box when the item meets its "Done when" and the Definition of Done below.

**Target:** Phase 1 live for pilot owners by **25 Jan 2027**, so they run the February rent cycle (25 Jan – 5 Feb) in DwellDesk.

## Definition of Done (every item)

- Spec and tasks written and approved before coding
- Code, migrations and tests merged; CI green (types, lint, unit, pgTAP, e2e where listed)
- RLS tests added for any new table; no cross-org leak
- Domain rules in `mission.md` still hold
- Works on a 390px-wide phone; plain-language copy
- Audit log entries for any sensitive action
- Deployed to staging and demoed with the seeded data

---

## Phase 0 — Foundations (week of 9 Dec)

- [ ] **0.1 Repo and tooling.** Monorepo per `techstack.md`, strict TS, lint, Vitest, Playwright, CI pipeline, Vercel preview deploys.
  *Done when:* an empty app deploys to staging from `main`.
- [ ] **0.2 Supabase projects.** dev/staging/prod in Mumbai; local Supabase; migrations and type generation wired up.
  *Done when:* `pnpm db:migrate` and `pnpm db:types` work locally and in CI.
- [ ] **0.3 Design tokens and shell.** Colours (deep green #0B3D34 / #0E5E4E, saffron #F2A93B, warm ground #F4F2EC), Manrope + Inter, header with DwellDesk logo + PG name + location, bottom nav, sheet, toast components.
  *Done when:* the shell renders for owner, warden and tenant areas.
- [ ] **0.4 External setup (non-code).** SMS DLT registration started; lawyer briefed on ID handling and DPA terms.

## Phase 1 — Pilot

### Identity and access
- [ ] **1.1 Staff auth and orgs.** Phone OTP login, create org on first login, `memberships`, `auth_org_ids()` / `auth_property_ids()` helpers, RLS baseline.
  *Done when:* pgTAP proves org A can't read org B; OTP rate limits work.
- [ ] **1.2 Staff invites and roles.** Owner invites wardens by phone and assigns properties; role-based navigation.
  *Done when:* a warden sees only assigned properties and none of the restricted screens.

### Property
- [ ] **1.3 Property setup.** Properties (address, city, UPI ID, billing mode, due day, notice days, lock-in, late-fee rule), floors, rooms, beds, bulk add.
  *Done when:* a 30-bed building is set up in under 10 minutes.
- [x] **1.4 Bed board.** Bed status view; owner bed map by floor with filters (empty, leaving, new, rent due); warden list view.
  *Done when:* status is correct for every combination of assignment and tenancy state.

### Tenants
- [x] **1.5 Tenancy model.** `tenants`, `tenancies`, `bed_assignments` with exclusion constraint, `tenancy_terms`.
  *Done when:* double-booking a bed fails at the DB; rent changes create new terms.
- [x] **1.6 Import existing tenants.** Add one by one or paste from a sheet: name, phone, bed, join date, rent, deposit held, current dues.
  *Done when:* 25 existing tenants import with correct opening balances and deposits.
- [ ] **1.7 Joining link and tenant onboarding.** Invite for a vacant bed (7-day expiry, one use), WhatsApp share link, 3-step tenant form (details, one ID image, consent + rules), versioned notice. _Built 2026-12-14 (link, 3-step form, consent with notice version and rules snapshot, bed Reserved). Still to verify: timing on a throttled slow phone._
  *Done when:* a tenant finishes in under 3 minutes on a slow phone; the bed shows Reserved.
- [x] **1.8 ID upload pipeline.** One-time upload URL, type/size checks, re-encode, private storage, owner-only 5-minute view with audit. _Metadata is stripped in core (no image library); the phone re-encodes photos. pgTAP proves no warden route and a logged view before any signed URL._
  *Done when:* a warden can't fetch an ID by any route; every view is logged.
- [x] **1.9 Owner approval.** Review sheet, approve or ask to re-upload; on approve: tenancy active, assignment active, first invoice (pro-rata) and deposit due created, tenant link issued. _Built 2026-12-14 (approve, ask for a new ID, cancel; deposit becomes a bill). The e2e test “onboarding → approval” passes (2026-12-15)._
  *Done when:* the e2e test "onboarding → approval" passes.

### Money
- [x] **1.10 Billing engine (core).** Pro-rata, calendar and anniversary cycles, term and assignment splits, rounding, late-fee rule. Pure functions in `packages/core`.
  *Done when:* property tests pass; 95% branch coverage. _Met 2026-12-15: core branch coverage 98%, enforced at 95% in CI._
- [ ] **1.11 Invoice generation job.** Daily idempotent job; one-off charges; dry-run preview for owners. _Built as an owner-pressed, idempotent “Create bills” (see decisions); the scheduled run waits for `apps/worker`._
  *Done when:* running the job twice creates no duplicates; a sample month reconciles to the rupee.
- [x] **1.12 Payments.** Tenant UPI intent link and UPI reference submission; warden cash/UPI entry; owner confirm or reject; allocation oldest-first; credit carry-over; duplicate UPI reference blocked. _Built: owner, warden and tenant (UPI link + reference) parts. E2e “warden cash → owner approve” and “invoice → reference → confirm” pass (2026-12-15); the receipt step waits for 1.13._
  *Done when:* e2e tests "invoice → reference → confirm" and "warden cash → owner approve" pass.
- [ ] **1.13 Receipts.** PDF generated by the worker on confirmation; available on the tenant link. _Built 2026-12-15 as a printable page (Print → Save as PDF): numbered per building, issued by the database on every confirmation, on the tenant link and the owner's Rent tab. The worker-made PDF waits for `apps/worker`._
- [x] **1.14 Reminders.** Unpaid list; "Remind" and "Remind all" open prefilled WhatsApp messages with the tenant link (via outbox for logging). _Logged in the audit log until the outbox/worker exists._

### Operations
- [ ] **1.15 Tenant page.** Rent due, Pay by UPI, submit reference, past payments and receipts, raise complaint, give notice (OTP step-up). _Built: dues, Pay by UPI, send reference, bills, payments, complaints, notice (owner confirms instead of OTP). Receipts: a list of receipts links to each one (1.13)._
- [x] **1.16 Complaints.** Tenant raises (category, note, photo); warden updates (open → in progress → fixed); tenant can reopen within 3 days; owner sees ones over 48 hours. _Photos arrive with the 1.8 upload pipeline._
- [x] **1.17 Notice and move-out.** Notice with planned date and lock-in/notice check; deposit ledger; settlement (deposit − dues − itemized deductions); refund record; bed freed. _A tenant's notice from their link waits for the owner's OK (instead of phone OTP, which is off for now). E2e “notice → settlement” passes (2026-12-15)._
  *Done when:* e2e "notice → settlement" passes and the tenant sees the same breakdown.
- [x] **1.18 Owner home.** To-do cards (approvals, payments to check, overdue, old complaints, empty/leaving beds) and month collection ring; property switcher. _Old complaints are on the list; approvals (1.9) join when built._

### Readiness
- [ ] **1.19 Privacy operations.** Retention job (ID images deleted 180 days after move-out, configurable), consent withdrawal handling, data export for owner. _Part 1 built 2026-12-15: retention period in Building settings; due ID photos (left past the period, cancelled bookings, replaced photos) deleted by the owner from Privacy, audited; owner CSV downloads (tenants, bills, payments), audited. Still to do: the scheduled deletion (needs `apps/worker`) and consent withdrawal (needs the legal opinion)._
- [ ] **1.20 Observability and backups.** Sentry, uptime checks, job and outbox alerts, restore drill on staging.
- [ ] **1.21 Pilot launch.** Import pilot owners' data, train wardens, support channel.
  *Done when:* pilot owners live by 25 Jan 2027.

## Phase 1.1 — After the pilot (Feb–Apr 2027)

- [ ] Owner connects own payment gateway (Razorpay/Cashfree); signed webhooks; auto-confirmation; idempotent by gateway event id
- [ ] WhatsApp Business API reminders and receipts (templates, opt-in recorded)
- [ ] Electricity sub-meter readings and split per bed by days occupied
- [ ] Room transfer in the UI (schema already supports it)
- [ ] Manager role
- [ ] Expenses log per property
- [ ] DwellDesk subscription billing and plan entitlements (₹699 / ₹1,299 / ₹1,899), trial handling
- [ ] ID view watermark; support access grants UI

## Phase 2 — Insights (from mid-2027)

- [ ] Vacancy loss, overdue trends, profit per building, occupancy forecast
- [ ] Owner AI assistant: read-only, tool-based, RLS-scoped, eval set of 50+ real owner questions, per-org quota (₹1,899 plan)
- [ ] Hindi and regional languages
- [ ] Rent agreement e-sign

## Decisions log

Record decisions that change this roadmap here, newest first.

| Date | Decision | Why |
|---|---|---|
| 2026-12-13 | Bills are created by the owner pressing “Create bills” (idempotent, adds late fees too), not by a scheduled worker, until worker hosting is chosen; payments are applied oldest bill first by a view instead of stored allocation rows | Zero cost; the service-role key stays out of apps/web; no allocation rows to keep in step when a payment is later rejected |
| 2026-12-14 | ID files: type checked by first bytes, metadata (EXIF/GPS/XMP/text) stripped by a pure function in `packages/core`; photos re-encoded on the phone. No image library | Techstack rule: no new dependency without a proposal; keeps the web app free of native modules |
| 2026-12-14 | The server uploads ID files with the anon key into a one-time slot the database issues; the owner can sign a 5-minute link only after logging the view | The service key never reaches the web app; every ID view is audited by construction |
| 2026-12-14 | A deposit agreed at approval is a "Security deposit" bill paid like rent; deposit held = ledger + paid deposit bills; an unpaid deposit is cancelled at move-out | Tenants pay it by UPI with the same flow; settlement stays correct |
| 2026-12-14 | A first, part-month bill is never due before the stay starts | A mid-month joiner was due on the 5th before joining and would get a late fee at once |
| 2026-12-15 | Until the worker exists, the owner deletes due ID photos with one button on Privacy (home shows a to-do); the database decides what is due and only lets Storage remove a file while it is stamped for deletion | Same pattern as "Create bills"; Supabase blocks deleting storage rows in SQL, so the Storage API does it with the owner's session |
| 2026-12-15 | Receipts are a printable page (no PDF library) until the worker exists; a database trigger numbers them per building (R-0001…) on every confirmation; insert-only; a payment later marked not received shows its receipt as cancelled | Tenants get receipts now; no confirm path can skip one; numbers are never reused |
| 2026-12-12 | Zero cost until the first PG is live: no domain; sign-in emails via a dedicated Gmail (app password) over SMTP; Vercel Hobby on `*.vercel.app`; Supabase free plan | Make the product work for one PG before spending; revisit Supabase Pro (backups), domain and India-hosted email before more owners join |
| 2026-12-12 | Email only for now: phone sign-in switched off (kept behind `PHONE_SIGN_IN_ENABLED`) until a real SMS provider is live | Owner wants everyone to sign up by email for now |
| 2026-12-12 | Staff can also sign in with an emailed 6-digit code, and owners can invite wardens by email, until a real SMS provider is set up; phone stays | No SMS provider yet; email codes need no DLT |
| 2026-12-12 | Staff sign-in codes go through a Supabase Send SMS hook in `apps/web` (any Indian provider); Firebase Auth rejected | Firebase Auth has no India data residency and would mean rebuilding sign-in and RLS |
| 2026-12-11 | Dev runs on local Supabase only; hosted projects are staging + prod in one org; org moves to Supabase Pro before the pilot | Free plan allows 2 projects, pauses idle projects and has no backups (needed for 1.20) |
| 2026-12-10 | SMS DLT registration deferred; staff sign-in uses Supabase test phone numbers until a provider is set up | Unblock build; real SMS needed before pilot launch (1.21) |
| 2026-12-09 | Gateway, WhatsApp API and AI assistant moved out of Phase 1 | Pilot date; merchant onboarding time; not enough data for AI |
| 2026-12-09 | No ID numbers stored, masked or full | Aadhaar Data Vault rules cover masked numbers |
| 2026-12-09 | Modular monolith on Next.js + Supabase (Mumbai) | Small team, low load, data residency |

## Open questions

- [ ] Pricing unit: per property or per org; bed caps per plan
- [ ] Default billing mode: calendar or anniversary
- [ ] ID retention period: legal opinion
- [ ] Gateway partner model: confirm with Razorpay/Cashfree and counsel
- [ ] Can wardens see tenant phone numbers?
- [ ] Worker hosting provider
