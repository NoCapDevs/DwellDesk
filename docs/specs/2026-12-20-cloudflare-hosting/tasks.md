# Tasks: Cloudflare hosting

- [ ] Bump `next` to the latest 16.5 patch; add `@opennextjs/cloudflare` and `wrangler`
- [ ] `wrangler.jsonc` (placement `aws:ap-south-1`, `nodejs_compat`), `open-next.config.ts`, scripts
- [ ] `VERCEL_ENV` → `APP_ENV` in the SMS guard and tests
- [ ] Local Worker preview; full e2e against it
- [ ] Docs: techstack, `docs/setup/cloudflare.md`, checklist, Supabase hook steps, decisions log
- [ ] (Owner) Cloudflare account and Workers Paid; connect the GitHub repo in Workers Builds
- [ ] Staging Worker: build variables, secrets, Cloudflare Access; Supabase redirect URLs and hook
- [ ] Production Worker: same; then switch off the Vercel project
