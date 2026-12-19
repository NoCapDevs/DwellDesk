# Existing residents: one link, check and lock (roadmap 1.6)

Design: [V4 prototype](../../design/DwellDesk%20Prototype%20V4.html), `tenantLinkView()` (stay
link), `joiningView()` and `joiningCard()`.

## The link

- Going live creates the PG's **residents' link** (`/r/<token>`), open for 10 days. It shows
  only this PG's rooms. It closes after 10 days or when the owner locks the list.
- The token is derived (HMAC with the account's link key), so the same link can be shown
  again. Only its hash is stored.
- Staff (owner, or a warden of the PG) see the link with Copy, **Share on WhatsApp** (the
  group message from the prototype) and **Print poster** (a printable A4 page with the PG
  name and the link). The poster has no QR code yet: QR images need a library, and that
  waits on the dependency decision for the desk QR (1.9).

## The resident (website, no app)

1. Landing: "<PG> is moving to DwellDesk", how it works, "You never type your rent or
   deposit; the PG adds those." **Start**.
2. **Sign in or create an account** with email and a 6-digit code (mobile sign-in waits
   for SMS). The code screen sends them back to the link.
3. **Your room**: floor chips, rooms with bed buttons. Beds already claimed or marked empty
   are disabled ("taken").
4. **About you**: full name, mobile, college or company, home town.
5. **Family**: their name, relation (Father, Mother, Guardian, Sibling), their mobile.
6. **ID**: type and a photo, through the existing pipeline (one-time slot, re-encoded,
   owner-only 5-minute view, audited). Never the number.
7. **Rules**: house rules, notice period, consent → **Send to my warden** → "Thanks,
   <name>! Your warden will check Room 102-A against the register."

Coming back to the link shows where their claim stands (waiting, confirmed, not living
here). One live claim per person per link. Two claims on one bed are blocked by the
database (unique index on live claims per bed).

## Staff: Existing residents (owner and warden)

`/owner/residents` and `/warden/residents`, reached from a card on the owner home and the
warden's Today while the week is open:

- Progress bar and legend: confirmed (mint), waiting (mustard), not filled yet (grey),
  empty.
- **Waiting for you**: each submission with what they filled (work, family contact, ID type,
  rules agreed). Staff fill **rent** (prefilled from the room's standard rent), **deposit
  held** (prefilled from the deposit rule) and **"<Month> rent already paid"**, then
  **Confirm**. **Not living here** rejects it. The owner can open the ID photo.
- **Not filled yet**: per bed, **Add** (name, mobile, rent, deposit, paid: a confirmed
  entry with no ID) or **Empty**. "Remind the group" gives a WhatsApp message.
- **Confirmed**: name, room, rent, deposit, paid or due; **Edit** sends it back to waiting.
- **Lock resident list** (owner only; disabled while anything waits). It does this:
  - Each confirmed claim becomes an active tenancy from the lock date, with its standard
    terms. Billing starts on the 1st of next month.
  - Unpaid this month → an opening bill "This month's rent", due now.
  - Deposit held → a deposit "received" entry ("Held before DwellDesk").
  - The ID and consent move to the tenancy. Beds with no one become vacant (nothing to
    do). The link closes.

## Data

- `residents_links` (property, version, token hash, closes_at, locked_at, empty bed ids):
  readable by the PG's staff.
- `resident_claims`: the submission, the staff-filled amounts and the outcome. Readable by
  the PG's staff; writes only through functions.
- `id_documents` and `consents` may belong to a claim until lock: `tenancy_id` becomes
  optional and `claim_id` is added. Exactly one of the two is set, except after lock, when
  both are.
- `tenants.user_id`: the resident's sign-in account, set at lock (used by 1.16).
- The ID clean-up list also covers IDs of rejected claims.
- The paste-a-sheet import is removed (function and screen): "no Excel import".

## Done when

e2e: owner goes live, then a resident signs up through the link and claims a bed. The
warden confirms them with rent prefilled. A second resident is blocked from the same bed.
A grey bed is added by staff and another is marked empty. The owner locks, and the
tenancies, the opening bill and the deposit exist. pgTAP covers every function, RLS, the
one-claim-per-bed rule and warden limits.
