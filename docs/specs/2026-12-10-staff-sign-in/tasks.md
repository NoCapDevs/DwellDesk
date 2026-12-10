# Tasks: Staff sign-in

- [x] Add `@supabase/ssr`, `@supabase/supabase-js`, `zod` (all in techstack)
- [x] `lib/supabase/{server,browser}.ts`, `proxy.ts` session refresh
- [x] `lib/session.ts`: `getStaffContext()` (user, membership, org, properties) + `requireOwner()` / `requireWarden()`
- [x] `/login` two-step OTP form with server actions and plain-language errors
- [x] `/welcome` create-PG form → `create_organization`
- [x] Header uses real org + property; sign out
- [x] Auth rate limits in `supabase/config.jsonc`
- [ ] Hosted: configure test phone numbers in the Supabase dashboard (manual)
- [ ] Before pilot: DLT-registered SMS provider; per-phone lockout via Auth hook
