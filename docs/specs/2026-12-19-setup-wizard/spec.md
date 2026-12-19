# Setup in five steps and go-live (roadmap 1.3, part of 1.5)

Design: [V4 prototype](../../design/DwellDesk%20Prototype%20V4.html), `ownerSetup()` and
`setupStepBody()`.

## What the owner sees

A setup screen with no app navigation: the wordmark, "Registering Sunrise Residency" (or
"Adding a PG") and **Exit** (sign out) or **Cancel** (back to a live PG). The eyebrow reads
"Sunrise Residency · step 2 of 5 · Rent rules"; five bars show progress. Each **Continue**
saves that step, so leaving and coming back resumes where the owner left off.

1. **Your PG**: "Tell us about your PG". PG name, area and city, type (Boys' PG, Girls' PG,
   Co-living, Hostel), UPI ID for rent ("Rent goes straight to you. DwellDesk never holds
   money.").
2. **Rent rules**: "How you charge rent". Chips: rent due by 1st / 5th / 10th; deposit
   none / 1 month's / 2 months' rent; notice 15 / 30 / 60 days; lock-in none / 3 / 6 / 11
   months; late fee none / ₹100 a day after 5 days / ₹500 flat. A rule saved earlier that
   matches no chip shows as its own chip, selected, so it is never lost silently.
   Rent months follow the calendar.
3. **Rooms**: "Floors, rooms and rent". Per floor (Ground, 1 … 9): rooms −/+ (1–30) and beds
   per room (1–6). Add a floor / Remove top floor. **Standard rent per bed** for each room
   size used ("Single room", "2-share room" …). Live count: "39 beds in 13 rooms".
   Room numbers: G01, G02 … on the ground floor, 101, 102 … on floor 1.
   Amenities are **not** asked here (they come with the joining link, 1.7).
4. **Wardens**: "Who runs the PG day to day?". Tick **I manage the PG myself**, or add
   wardens by name + email (the same invite as Staff). Button reads "Skip for now" when
   neither.
5. **Go live**: "Ready to go live". Summary (PG, rooms, rent, rules, wardens) and "What
   happens next" (share one link; residents fill in their own details; you add rent and
   deposit, then lock). **Go live**.

After go-live: "Sunrise Residency is live" with the next steps and **Go to my dashboard**.
The residents' link card arrives with 1.6 and the enquiry QR with 1.9.

## Hidden until live

- An owner whose current PG isn't live is sent to its setup. The owner home, rooms, rent and
  staff screens never show a PG that isn't live.
- New owner accounts land on step 1 with name and area filled in.
- "Add a PG" opens the same five steps.
- A warden sees only live PGs. A warden whose PGs aren't live yet sees "Not open yet:
  <owner> is still setting up <PG>."
- The layout can only be replaced before go-live. After that, rooms change on the Rooms tab.

## Data

- `properties`: `pg_type` (boys, girls, coliving, hostel), `self_managed`, `setup_step`
  (1–5, for resuming), `live_at`. Existing PGs are live (backfilled with `created_at`).
- `property_settings.deposit_months` (0–3, default 2): the deposit rule, used to prefill
  joining links and the residents' week.
- `standard_rents (property_id, beds_per_room, rent)`: whole rupees in paise. Members of the
  PG can read it (wardens prefill joining links with it: a rate, not a total); only the
  owner changes it.
- `room_amenities (room_id, amenity)`: AC, Attached bathroom, Balcony, Wardrobe, Study
  table, Geyser, Window. Read by the PG's members; owner writes for now (1.7 adds the
  warden path).
- Functions: `save_pg_details` (create or update step 1), `setup_layout` (replace floors,
  rooms and beds; refused once live), `set_standard_rents`, `set_self_managed`,
  `go_live` (needs a UPI ID, at least one bed and a standard rent for every room size; sets
  calendar months if unset). All owner-only, audited.

## Not in this item

Residents' link (1.6), enquiry QR (1.9), amenities picker (1.7), editing standard rents
after go-live beyond the PG settings card.

## Done when

A 30-bed PG goes live in under 10 minutes on a phone (e2e: new owner → five steps → live
→ dashboard, at 390px). pgTAP covers every function, the live gate and cross-PG access.
