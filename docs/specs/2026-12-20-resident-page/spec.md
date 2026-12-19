# Resident page behind sign-in (roadmap 1.16)

A resident who has an account (joined by a bed link, or confirmed in the residents' week) signs
in like everyone else and lands on **/me**: their stay at their PG.

- Same content as the personal link page (`/t/<token>`, 13 Dec): rent due, Pay by UPI, send the
  UPI reference, receipts, complaints, give notice, and after leaving, the deposit breakdown.
- **Give notice needs a fresh code** (step-up): the first tap emails a 6-digit code; the notice
  is sent only with the right code for the signed-in account.
- Sign-in routing: no staff account but a stay → /me. Neither → "No account for this login".
- Several stays (moved PGs): the current one first, a switcher for the others.
- "You're in" (bed link) and "You're confirmed" (residents' link) get **Open my page**.
- Residents added by hand without an account keep using the personal link from their PG.

## Data

- `my_stays()`: the signed-in person's stays (not cancelled), current first.
- `my_stay_token(p_tenancy_id)`: the personal-link token for one of *their own* stays (makes
  one if needed). The page then uses the existing token functions, so access rules don't fork.
