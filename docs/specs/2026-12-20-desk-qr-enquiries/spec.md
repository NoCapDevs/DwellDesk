# Desk QR enquiries (roadmap 1.9)

A QR on the PG's front desk (and a link the owner can share) opens a public page for that PG.
No account. Enquiries only: joining stays on the bed link (1.7).

## Public page `/e/<token>`

- PG name, area and city, PG type, notice and lock-in, deposit rule, house rules.
- Free beds per room type (beds in the room): rent (the standard rent), amenities across those
  rooms, "N free now" or "opens on <date>" (a bed with a known last day). Beds held by an open
  joining link or blocked are not free.
- **I'm interested** → name, mobile, room type (or "Any"), move-in month (this month to +5),
  best time to visit (morning / afternoon / evening), and an unticked box:
  "Send me WhatsApp messages when a bed opens at <PG>. I can stop them any time."
  When ticked, the time and that exact wording are stored (the wording comes from the server).
- Same mobile again within 30 days (still open): the enquiry is updated, not duplicated.
- Not more than 30 new enquiries per PG per hour (spam guard). Only a live PG has a page.

## Enquiries (owner and the PG's wardens)

- List by status: **New → Visit fixed → Visited → Link sent → Moved in**, plus Closed.
- Actions: Fix a visit (date), Visited, Close, and from Visited: **Send a joining link** →
  the bed list with the 1.7 link panel prefilled with name and mobile. The link is attached to
  the enquiry; when that link is used the enquiry shows **Moved in**.
- Tap to call / WhatsApp the person.
- **Desk QR**: a printable poster with the QR and the link. The QR is drawn by a small pure
  encoder in `packages/core` (byte mode, error correction M), so there is no new dependency.

## Data

- `properties.enquiry_token` (random, made when first asked for).
- `enquiries`: RLS forced, select for staff of that PG; writes only through functions.
- Functions: `enquiry_token(property)`, `enquiry_view(token)` (anon), `submit_enquiry(...)` (anon),
  `set_enquiry_status(id, status, visit_on)`, `attach_enquiry_link(id, link_token)`.
