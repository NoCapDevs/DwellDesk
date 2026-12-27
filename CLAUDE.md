# CLAUDE.md

Read `docs/product/mission.md` (domain rules), `docs/product/techstack.md` (engineering rules)
and `docs/product/roadmap.md` (build order) before any change.

- Each roadmap item gets `docs/specs/<yyyy-mm-dd>-<slug>/spec.md + tasks.md` before code.
- Money is integer paise (`Paise` from `@dwelldesk/core`). Round only at line level, half-up to whole rupees.
- Business dates are `LocalDate` strings in Asia/Kolkata; never use `new Date()` arithmetic for them.
- `packages/core` is pure: no framework, DB or Node imports (lint-enforced).
- Every new table: RLS enabled **and forced**, explicit grants, pgTAP test in `supabase/tests/database/`.
- Financial tables are insert-only; corrections are reversal rows.
- Never store ID numbers. Never show wardens money totals, ID images or exports.
- The API stops at 1,000 rows without saying so: a list that can grow needs a database function or `everyRow`, and many ids need `inParts` (`apps/web/lib/long-lists.ts`).
- TypeScript is pinned to 6.0.x because typescript-eslint does not support TS 7 yet.
- Verify with: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`; DB: `pnpm db:start && pnpm test:db`.
