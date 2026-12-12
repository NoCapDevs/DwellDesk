# Critical-flow e2e tests

The Playwright tests `techstack.md` asks for. They close the "done when" of roadmap **1.9**,
**1.12** and **1.17**.

## Flows (one tenant, start to finish, at 390px)

1. **Onboarding → approval.** The owner makes a joining link on an empty bed (rent and
   deposit set). A new tenant (no login) fills the 3 steps with a real image file. The owner
   sees "to approve", views the ID (picture shown), approves, and gets the tenant's page link
   from "Send their page on WhatsApp". The tenant page shows the deposit bill and rent due.
2. **Warden cash → owner approve.** The warden records ₹2,000 cash for the tenant. The
   owner sees it under "Waiting for your OK" (entered by the warden) and confirms.
3. **Invoice → UPI reference → confirm.** The tenant sends the rest by UPI reference from
   their page; the owner confirms; the tenant sees "All paid". Receipts (1.13) are not built
   yet, so this flow stops at the confirmation.
4. **Notice → settlement.** The tenant gives notice for today; the owner confirms the date
   and settles with a refund by UPI; the tenant page shows the same breakdown as the owner.

## How the tests run

- A `setup` project signs the owner and warden in once (the email code is read from
  Mailpit) and saves their sessions to `e2e/.auth/` (git-ignored). Local Supabase sends one
  code per address per 60 s, so the flows reuse these sessions; a session younger than
  45 minutes is reused on reruns.
- Every run makes its own tenant (random name and phone), so runs don't depend on each
  other. The tenant leaves on the day of the run, so the bed is free again the next day.
- One worker, so the shared local database is touched by one test at a time.
- Needs only local Supabase with `seed.sql` and the built app, as in CI.

## Not covered

- The timed onboarding on a throttled phone (1.7) stays a manual check.
- Receipts (1.13).
