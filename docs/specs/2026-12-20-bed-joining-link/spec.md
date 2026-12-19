# Bed joining link (roadmap 1.7)

Replaces the 14 Dec joining link (no account, owner approves every new resident).

## Staff: Create joining link

From an empty bed on Rooms (owner or warden):

- **Rent / month** and **Deposit** prefilled from the room's standard rent (by beds in the room)
  and the PG's deposit rule. Wardens see: "Standard rent for this room is ₹X. If you change
  it, <owner> gets asked to OK it."
- **Moving in**: a date, today to 90 days ahead.
- **In this room**: amenities chips (AC, Attached bathroom, Balcony, Wardrobe, Study table,
  Geyser, Window). Picked once; saved for the room and shown again next time.
- **Tenant's name** and **their mobile**, both optional (prefill the form and the WhatsApp).
- **Create joining link** → "Link ready", Room held for 48 hours, the WhatsApp message, Copy
  link, Share on WhatsApp. When the rent differs: "Rent differs from your standard ₹X…".
- The bed shows **Link sent · held** until the link is used or 48 hours pass. A new link for
  the bed stops the old one.

## Tenant

`/j/<token>`:

1. Landing, terms first: "<name>, your bed is ready", room and bed, rent, deposit, moving in,
   room type, notice, lock-in, amenities, "These terms are fixed. If anything looks wrong,
   call <sender> before you continue." → **Looks good, let's go**.
2. Sign in or create an account (email + code), back to the link.
3. About you → Family → ID → Rules + consent → **Join**.
4. "You're in, <first>!" with what happens next. Coming back shows the same.

A used link shows "This link was already used" to anyone else; an expired one says to ask the
PG for a new link.

## Rate rule

- The rent on the link equals the standard, or the owner made the link → no approval; the
  stay is active at once.
- A warden-set rent that differs (or no standard set) → the stay is still active, bills use
  the standard rent, and the owner sees **Approve rate / Flag** on home and New residents.
  - Approve: the warden's rent applies from the first day not yet billed.
  - Flag: bills stay on the standard; the warden is asked why (outside the app for now).

## Data

- `invites`: name, mobile, standard rent, `needs_ok`; links last 48 hours.
- `rate_decisions` (owner-only read; RLS forced): stay, standard, offered, asked by, status.
- `tenants`: work, home town, family name, relation, mobile; residents' week copies them too.
- Functions: `create_bed_link`, `join_view`, `join_bed` (signed in only), `mark_join_id_uploaded`,
  `resend_join_id`, `decide_rate`. The anonymous `submit_joining` path is removed.
- IDs: one-time slot, owner-only view as before (1.8); accepted on arrival, no approval step.

## Not in this item

The resident's own page behind sign-in (1.16) is next; until then "You're in" lists next steps.
