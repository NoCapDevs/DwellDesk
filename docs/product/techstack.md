# Tech stack and engineering rules

> How DwellDesk is built. Follow these choices; propose a change in writing before adding a new framework, service or dependency that isn't listed here.

## Stack

| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict) everywhere | `strict: true`, no `any` without a comment explaining why |
| Monorepo | pnpm workspaces + Turborepo | One repo, one deploy pipeline |
| Web app | Next.js (App Router) | Owner, warden and tenant areas in one app; installable PWA |
| UI | Tailwind CSS + a small set of own components (shadcn/ui as a base is fine) | Fonts: Manrope (headings, numbers), Inter (body) |
| API | Next.js route handlers / server actions calling `packages/core` | Zod validation at every boundary |
| Database | Supabase Postgres, region `ap-south-1` (Mumbai) | RLS forced on all org tables |
| Auth | Supabase Auth, email OTP for staff for now (phone OTP once SMS is live); custom hashed link tokens for tenants | OTP via an Indian SMS provider (DLT-registered) |
| Alert emails | `nodemailer` over SMTP, only when WhatsApp can't deliver (approved Dec 2026, WhatsApp task 11) | Its own mailbox, not the sign-in one; no names, amounts or phone numbers |
| File storage | Supabase Storage, private buckets only | Signed URLs issued by the API |
| Jobs | `pg_cron` → `pgmq` queue → `apps/worker` (Node) | Idempotent jobs with retries and backoff |
| Messaging | Transactional outbox table, sent by the web app when Supabase's scheduler wakes it. WhatsApp through Meta's Cloud API; `wa.me` share links for messages a person sends | No direct provider calls inside request handlers |
| Payments | Proof only: residents pay the PG directly; DwellDesk keeps the screenshot or cash entry, the owner's approval and both times. No UPI ID, pay link or payment QR | DwellDesk never holds or moves tenant money |
| PDFs | Tenant details: made in the web app on request with `pdf-lib`, `@pdf-lib/fontkit` and Noto Sans (approved Dec 2026), never stored. Receipts are a page to print; settlement statements later | An uploaded PDF must keep all its pages. [Why](../specs/2026-12-27-rent-proof/spec.md#new-libraries-approved-by-the-owner-27-dec-2026) |
| Hosting | Vercel (functions in `bom1`), worker on a small container host | All personal data stays in India |
| Errors / analytics | Sentry (PII scrubbed), PostHog (org/role only) | |
| Testing | Vitest (unit), fast-check (property tests), pgTAP (RLS/DB), Playwright (critical flows) | |

## Repository layout

```
apps/
  web/            Next.js app: (owner)/, (warden)/, t/[token]/ (tenant), api/
  worker/         jobs: invoice generation, late fees, reminders, receipts, retention, outbox dispatch
packages/
  core/           pure domain logic: billing, pro-rata, allocation, settlement, permissions. No framework imports.
  assistant/      WhatsApp: what a typed message means. Pure, like core. Word list in src/words.ts.
  db/             SQL migrations, generated types, query helpers, seed scripts
  ui/             shared components and design tokens
supabase/
  migrations/     forward-only SQL
  tests/          pgTAP tests (RLS, constraints)
docs/
  product/        mission.md, techstack.md, roadmap.md
  specs/          one folder per feature: spec.md + tasks.md
```

## Data conventions

- Every org-scoped table has `org_id uuid not null`, first column in composite indexes.
- IDs: `uuid` (v7). Timestamps: `timestamptz`. Business dates: `date`, computed in `Asia/Kolkata`.
- **Money: `bigint` paise** in the DB and `number` paise (integers) in TS, wrapped in a `Paise` branded type. Format to rupees only in the UI. Round only at line level, half-up, to whole rupees.
- Enums as Postgres enums or `check` constraints; mirror them in TS from generated types.
- Names: snake_case in SQL, camelCase in TS. Tables plural.

## Core schema (summary; full detail in migrations)

`organizations, users, memberships, membership_properties, support_grants` ·
`properties, floors, rooms, beds` ·
`tenants, tenancies, bed_assignments (EXCLUDE gist on bed_id + period), tenancy_terms, invites, tenant_links` ·
`invoices (unique tenancy_id + period), invoice_lines, rent_requests (one open per bill), bill_events (insert-only), payments, payment_allocations, deposit_ledger, settlements` ·
`id_documents (no number column), consents, complaints, audit_log (append-only, monthly partitions), outbox, entitlements`

Bed status is a SQL view over `beds` + `bed_assignments` + `tenancies`.

## Database rules

1. **RLS enabled and forced** on every org-scoped table, default deny. Policies use `security definer` helpers `auth_org_ids()` and `auth_property_ids(org_id)` derived from `memberships`.
2. App requests run as the signed-in user (anon key + user JWT). **The service role key is only used in `apps/worker` and webhook handlers**, and those code paths always filter by an explicit `org_id`.
3. Financial tables (`invoice_lines, payments, bill_events, deposit_ledger, audit_log`): grant `INSERT` and `SELECT` only. Status changes go through `security definer` functions. Corrections are reversal rows.
4. Every migration is forward-only SQL, reviewed in the PR. Destructive changes take two releases (expand, then contract).
5. Every new table ships with pgTAP tests: a user from org A sees zero rows of org B; a warden can't read restricted tables.
6. Use the transaction-mode pooler; never rely on session state.
7. The API sends at most 1,000 rows of a list and doesn't say when there are more. A list that can grow is worked out in a database function or read to the end with `everyRow`. Ids go into the address, which has a limit too: `inParts` (both in `apps/web/lib/long-lists.ts`).

## API rules

- Validate all input with Zod; return typed errors `{ code, message }` in plain English.
- Money-moving POSTs (payments, confirmations, settlements, charges) require an `Idempotency-Key` header and are safe to retry.
- Check role and property scope in the handler *and* rely on RLS. Never trust the client for `org_id`.
- Write `audit_log` in the same transaction as the action it records.
- Side effects (messages, PDFs) go to the outbox or queue, never inline.

## Security and privacy rules

- **Never store any ID number.** No OCR of IDs. Reject PRs that add such a field.
- Uploads: API issues a one-time upload URL; server checks magic bytes (JPEG/PNG/PDF), ≤ 5 MB, re-encodes images to strip EXIF/GPS; path `org/<org_id>/ids/<uuid>`.
- ID image view: owner only → audit log → 5-minute signed URL.
- Tenant link tokens: 256-bit random, store SHA-256 hash only, scoped to one tenancy, revocable. OTP step-up for giving notice, consent changes and documents.
- OTP: 5 attempts then lockout; rate limit by phone and IP.
- No personal data in logs, Sentry events or analytics. Log `org_id`, `request_id`, ids only.
- Secrets only in Vercel/Supabase/worker secret stores. Nothing in the repo.

## Testing rules

- `packages/core` billing, pro-rata, allocation and settlement: ≥ 95% branch coverage, plus fast-check property tests for invariants (invoice total = Σ lines; Σ allocations ≤ payment amount; deposit ledger never negative).
- RLS: pgTAP for every table.
- Playwright for the four critical flows: onboarding → approval; bill → screenshot → approve → receipt; warden cash → resident confirms → owner approves; notice → settlement.
- Fixed clock in tests (`Asia/Kolkata`), including month-end, leap-year and 31-day cases.

## Environments and CI

- `dev` = local Supabase (Docker); `staging` and `prod` = separate hosted Supabase projects in one org (Pro plan for prod) and Vercel environments. A seeded demo org (2 properties, 60 beds) in dev and staging; never copy prod data.
- PR checks: typecheck, lint, unit + property tests, pgTAP, migration dry-run, preview deploy.
- Merge to `main` → migrate and deploy staging → smoke test → manual promote to prod.

## Commands (keep this list current)

```
pnpm install
pnpm dev                 # web + worker + local supabase
pnpm test                # vitest
pnpm test:db             # pgTAP via supabase test db
pnpm test:e2e            # playwright
pnpm db:migrate          # apply migrations locally
pnpm db:types            # regenerate TS types from schema
pnpm db:seed             # demo org
pnpm lint && pnpm typecheck
```

## Never do

- Store money as float or rupees-with-decimals
- Update or delete a financial row
- Use the service role key in the browser or in user-facing request paths
- Store an Aadhaar or other ID number, or run OCR on IDs
- Send a message or call a provider inside a request transaction
- Store bed status in a column
- Show a warden totals, ID images or exports
- Add a dependency or service not listed here without a written proposal
