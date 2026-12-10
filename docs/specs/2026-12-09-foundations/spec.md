# Spec: Foundations (roadmap 0.1, 0.2, 0.3)

Status: **Draft — awaiting owner approval** · Author: engineering · 2026-12-09

## Goal

A repo where every later roadmap item can be built, tested and deployed the same way:
one monorepo, strict TypeScript, one CI pipeline, a local Supabase with forward-only
migrations, and an app shell that already looks like DwellDesk for owner, warden and tenant.

## Scope

### 0.1 Repo and tooling
- pnpm workspaces + Turborepo. Layout exactly as `techstack.md` → *Repository layout*.
- `tsconfig.base.json` with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.
- ESLint (flat config, typescript-eslint, Next plugin for `apps/web`). `no-explicit-any` is an error.
- Vitest in every package; `@vitest/coverage-v8` with per-package thresholds.
- Playwright wired in `apps/web` (one smoke test for the shell). Critical-flow tests arrive with their features.
- GitHub Actions: typecheck, lint, unit, pgTAP, migration dry-run, build. Vercel previews are configured in Vercel, not in the repo.

### 0.2 Supabase
- `supabase/` folder (config, migrations, tests). Local stack via the `supabase` CLI (pinned as a dev dependency).
- `pnpm db:migrate` → `supabase migration up`; `pnpm db:reset` → reset + seed; `pnpm db:types` → `packages/db/src/database.types.ts`.
- dev/staging/prod projects are created in the Supabase dashboard in `ap-south-1` (manual, see tasks).

### 0.3 Design tokens and shell
- Tokens in `packages/ui`: deep green `#0B3D34` / `#0E5E4E`, saffron `#F2A93B`, warm ground `#F4F2EC`; Manrope (headings, numbers), Inter (body).
- Components: `AppHeader` (DwellDesk logo + PG name + location), `BottomNav`, `Sheet`, `Toast`, `PrimaryButton` (full-width, ≥ 44px), `StatusPill` (colour always paired with a word).
- Routes: `/owner`, `/warden`, `/t/[token]` each render the shell with placeholder content.
- Indian formatting helpers in `packages/core`: `₹1,10,500`, `5 Jan`, `+91 98765 43210`.

## Out of scope
OTP login, data fetching, real navigation targets (each arrives with its roadmap item).

## Done when
- `pnpm install && pnpm typecheck && pnpm lint && pnpm test && pnpm build` pass locally and in CI.
- `pnpm db:migrate` and `pnpm db:types` work against local Supabase.
- The shell renders for owner, warden and tenant at 390px wide.
- An empty app deploys to staging from `main` (needs the Vercel project — manual).
