# Spec: Send SMS hook for staff sign-in codes

Status: **Draft — awaiting owner approval** · 2026-12-12

## Goal
Supabase Auth hands every sign-in code to our own endpoint instead of a built-in SMS
provider, so we can use any Indian SMS provider (decision 2026-12-12; Firebase rejected:
no India data residency for Auth, large rework). Sign-in screens and the database don't change.

## Endpoint
`POST /api/hooks/send-sms` in `apps/web` (Vercel functions in `bom1`, so phone numbers and
codes stay in India). Not behind `proxy.ts`; no Supabase session or service role key.

1. **Verify the signature** (Standard Webhooks, as Supabase sends it):
   headers `webhook-id`, `webhook-timestamp`, `webhook-signature` (`v1,<base64>`, may hold
   several, space-separated). HMAC-SHA256 over `id.timestamp.body` with the secret from
   `SEND_SMS_HOOK_SECRET` (`v1,whsec_<base64>`). Constant-time compare. Timestamp more
   than 5 minutes off → reject. Missing/bad → `401`.
2. **Validate the body** (Zod): `user.phone` (digits, Indian mobile only) and `sms.otp`
   (4–10 digits). Anything else → `400`.
3. **Send** with the provider named in `SMS_PROVIDER`, with a 4-second timeout.
4. **Reply** `200 {}` on success. On failure:
   `{"error":{"http_code":<status>,"message":"<plain text>"}}` with the same status, so Auth
   shows a clean error and the login screen says "We couldn't send the code".

Fail closed: no secret, unknown provider or provider error → the code is not sent.

## Providers
`SmsSender.send({ phone: '+91XXXXXXXXXX', otp })`. Each provider is one small file.

| `SMS_PROVIDER` | Use | Notes |
|---|---|---|
| `log` | local and staging | Writes the code to the server log. **Refused when `VERCEL_ENV=production`.** |
| (real provider) | pilot and prod | Chosen when DLT / provider account is ready; added as a new file |

The code itself is never logged by anything except the `log` provider.

## Message
`DwellDesk: <otp> is your sign-in code. Do not share it with anyone.` Fixed text (DLT
templates must match exactly); the provider file owns it.

## Test numbers
Supabase `test_otp` numbers never reach the hook (Auth checks them first), so the seeded
demo staff keep signing in with `123456` everywhere.

## Configuration
| Where | Setting |
|---|---|
| Local `supabase/config.jsonc` | `auth.hook.send_sms` → `http://host.docker.internal:3000/api/hooks/send-sms` with a LOCAL ONLY secret; placeholder Twilio kept only because the CLI turns phone sign-in off without one |
| `apps/web/.env.local` | `SEND_SMS_HOOK_SECRET` (same local secret), `SMS_PROVIDER=log` |
| Hosted Supabase | Auth → Hooks → Send SMS → HTTPS endpoint + generated secret |
| Vercel | `SEND_SMS_HOOK_SECRET`, `SMS_PROVIDER` per environment (server-only, not `NEXT_PUBLIC_`) |

Staging deployments are behind Vercel Deployment Protection: the hook URL carries the
`x-vercel-protection-bypass` query parameter (Vercel's "Protection Bypass for Automation").

## Rules this touches
- "No direct provider calls inside request handlers" (techstack, Messaging) is about
  tenant/owner messages through the outbox. A sign-in code must be sent while Auth waits,
  so this endpoint is the one exception.
- Secrets only in Supabase/Vercel secret stores; the local secret is LOCAL ONLY, like the
  local anon key.

## Out of scope
Choosing the real provider; per-phone 5-attempt lockout (separate Auth hook, open item).

## Done when
- Unit tests: signature valid / wrong secret / tampered body / stale timestamp / several
  signatures; payload validation; `log` refused in production.
- Local: signing in with a non-test number logs the code and the code signs in.
- Typecheck, lint, tests, build, pgTAP all pass.
