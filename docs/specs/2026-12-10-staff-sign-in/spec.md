# Spec: Staff sign-in and first login (roadmap 1.1, part 2)

Status: **Draft — awaiting owner approval** · 2026-12-10

## Goal
Owners and wardens sign in with their phone number and a one-time code. A new owner names
their PG on first login; a warden lands in the org that invited them.

## SMS provider
Codes are sent through our Send SMS hook (docs/specs/2026-12-12-sms-hook). DLT registration is deferred (decision 2026-12-10). Until a real provider is set up:
- **Local:** Supabase `test_otp` codes for the seeded staff numbers (`supabase/config.jsonc`).
- **Hosted staging/pilot:** test phone numbers + fixed codes configured in the Supabase
  dashboard (Auth → Providers → Phone). Real SMS needs a provider before pilot launch.

## Flow
1. `/login`: "Your mobile number" (+91 shown, 10 digits) → **Send code**.
2. Same screen, step 2: "Enter the 6-digit code sent to +91 98765 43210" → **Sign in**.
   "Change number" and "Send again" (after 60 s) links.
3. After sign-in:
   - pending staff invites for this phone are accepted (1.2);
   - no active membership → `/welcome`: "What's your PG called?" → **Continue** creates the
     org (owner membership + audit) → `/owner/setup`;
   - owner → `/owner`; warden → `/warden`.
4. **Sign out** from the header menu.

## Session and routing
- `@supabase/ssr` cookie sessions; `proxy.ts` refreshes the session on every app request.
- Area layouts check the role on the server and redirect:
  signed-out → `/login`; wrong role → that user's own area ("hide, don't lock").
- Active org = the user's first active membership (multi-org switching is not in Phase 1).
- Header shows the org name and the current property's name and city.

## Rate limits
Enforced by Supabase Auth (the code check endpoint is public, so app-only limits could be
bypassed):
- one code per phone per 60 s (`sms.max_frequency`), `sms_sent` per hour per project,
- `token_verifications` (15) and `sign_in_sign_ups` (20) per IP per 5 minutes; email sign-in disabled.
The UI shows plain messages: "Too many tries. Wait a few minutes and try again."
A per-phone 5-attempt lockout needs an Auth hook; tracked as an open item before pilot.

## Done when
A seeded owner and warden can sign in locally with the test code and land in the right area;
a brand-new number creates its PG; signed-out visits to `/owner` go to `/login`.
