# Tasks: Send SMS hook

- [x] `apps/web/lib/sms/webhook.ts`: Standard Webhooks signature check (Web Crypto)
- [x] `apps/web/lib/sms/payload.ts`: Zod schema for the hook body
- [x] `apps/web/lib/sms/providers.ts`: `SmsSender`, `log` provider, provider selection
- [x] `apps/web/app/api/hooks/send-sms/route.ts`
- [x] Unit tests for all of the above
- [x] Local config: `auth.hook.send_sms`, placeholder Twilio kept (CLI needs it to enable phone); `.env.example`
- [x] Local check: non-test number signs in using the logged code
- [x] Guides: hosted Supabase hook + Vercel env vars
