# Hosting move: Vercel → Cloudflare Workers

> **On hold (20 Dec 2026).** The owner paused this move to build the WhatsApp assistant pilot
> first. Vercel stays the host. Nothing below has been started.

Decided by the owner on 20 Dec 2026. The web app moves from Vercel to Cloudflare.
Supabase (Mumbai) is unchanged.

## What changes

| | Vercel today | Cloudflare |
|---|---|---|
| Runtime | Vercel functions in `bom1` | One Cloudflare Worker per environment, built with the OpenNext adapter |
| Where code runs | Mumbai | `placement.region = "aws:ap-south-1"`: the Cloudflare data centre closest to Supabase Mumbai |
| Staging | `dwelldesk-staging.vercel.app` (every push to `main`) | Worker `dwelldesk-staging` on `*.workers.dev`, deployed from `main` |
| Production | `dwell-desk.vercel.app` (`production` branch) | Worker `dwelldesk` on `*.workers.dev`, deployed from `production` |
| Public env (`NEXT_PUBLIC_*`) | Vercel env vars | Build variables (inlined by `next build`) |
| Secrets (`SEND_SMS_HOOK_SECRET`, `SMS_PROVIDER`) | Vercel env vars | Worker secrets (`wrangler secret put`), kept across deploys |
| Staging protection | Vercel Deployment Protection | Cloudflare Access on the staging hostname |

## New dependencies (proposal, per techstack rules)

- `@opennextjs/cloudflare` (runtime): the adapter Cloudflare documents for Next.js. It turns
  the `next build` output into a Worker. Needs Next.js `>=16.5.2`, so `next` moves from
  16.5.1 to the latest 16.5 patch.
- `wrangler` (dev only): Cloudflare's CLI for local preview, secrets and deploy.

No alternative is as mature for Next.js 16 on Workers. Both are maintained by Cloudflare
and OpenNext. Risk: `proxy.ts` (Node middleware) is **experimental** in the adapter.
`proxy.ts` only refreshes the Supabase session and redirects, and the e2e suite runs
against the Worker build, so a break shows up before deploy.

## Code changes

- `VERCEL_ENV` → `APP_ENV` (`development | staging | production`) in the SMS sender guard
  and its tests. The guard (no `log` SMS provider in production) stays.
- `apps/web/wrangler.jsonc`, `apps/web/open-next.config.ts`; scripts `preview`, `deploy:staging`,
  `deploy:prod`. `vercel.json` removed.
- `next.config.ts`: unchanged headers; add the OpenNext dev hook.
- CI: build step comment and a Worker build check. Deploy runs from Cloudflare Workers Builds
  (Git integration), not from GitHub Actions, so no Cloudflare token lives in GitHub.
- Docs: `techstack.md` Hosting row and secrets line, `docs/setup/cloudflare.md` (replaces
  `vercel.md`), manual checklist, Supabase hook URL steps, roadmap decisions log.

## Limits that matter

- **Plan:** Workers Free allows 10 ms CPU per request and 100,000 requests a day. Rendering
  a signed-in page usually takes more than 10 ms, so the app needs **Workers Paid (US$5 a
  month)**. This replaces the 12 Dec "zero cost" decision for hosting.
- Request body: 100 MB on the free Cloudflare plan; ID uploads are at most 5 MB. Fine.
- Data residency: placement keeps processing near Mumbai, but it is a latency hint, not a
  legal guarantee. A strict India-only guarantee needs Cloudflare's Data Localization Suite
  (Enterprise). Personal data at rest stays in Supabase Mumbai as before.

## Not in this change

- The background worker (`apps/worker`). A Cloudflare Worker with Cron Triggers could later
  be its host; that is its own decision.
- A custom domain.

## Done when

- `opennextjs-cloudflare preview` serves the app locally and the full e2e suite passes
  against it.
- Staging and production Workers are live, Supabase auth redirect URLs and the SMS hook
  point at them, and the Vercel project is switched off.
