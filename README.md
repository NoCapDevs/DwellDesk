# DwellDesk

Mobile-first web app that runs the monthly cycle of an Indian PG or hostel: fill a bed,
collect rent, fix complaints, settle move-outs.

- Product: [docs/product/mission.md](docs/product/mission.md)
- Engineering rules: [docs/product/techstack.md](docs/product/techstack.md)
- Build order: [docs/product/roadmap.md](docs/product/roadmap.md)
- Feature specs: [docs/specs/](docs/specs/)
- Hosted Supabase setup: [docs/setup/supabase-hosted.md](docs/setup/supabase-hosted.md)
- Vercel deployment: [docs/setup/vercel.md](docs/setup/vercel.md)
- Sign-in emails, free with no domain (Gmail): [docs/setup/gmail-smtp.md](docs/setup/gmail-smtp.md)
- Sign-in emails with your own domain (Brevo): [docs/setup/brevo-smtp.md](docs/setup/brevo-smtp.md)

## Getting started

Needs Node 22+ (see `.nvmrc`), pnpm, and Docker (for local Supabase).

```sh
pnpm install
pnpm db:start        # local Supabase; applies migrations + supabase/seed.sql
pnpm dev             # web on http://localhost:3000
```

Shell previews: `/owner`, `/warden`, `/t/demo-token`.

## Commands

```sh
pnpm test            # vitest (unit + property tests)
pnpm test:coverage   # with coverage thresholds (core: 95% branches)
pnpm test:db         # pgTAP (RLS, constraints) — needs local Supabase running
pnpm test:e2e        # playwright at 390px
pnpm db:migrate      # apply new migrations locally
pnpm db:reset        # rebuild local DB from migrations + seed
pnpm db:types        # regenerate packages/db/src/database.types.ts
pnpm lint && pnpm typecheck
```

## Layout

```
apps/web        Next.js: (owner)/owner, (warden)/warden, t/[token] (tenant)
apps/worker     background jobs (service role; always filter by org_id)
packages/core   pure domain logic: money (paise), dates (Asia/Kolkata), billing
packages/db     generated DB types + helpers
packages/ui     design tokens + shell components
supabase/       migrations (forward-only), pgTAP tests, seed
```
