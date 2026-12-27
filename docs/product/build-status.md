# Build status against the 18 Dec plan

The roadmap changed on 18 Dec 2026 ([roadmap.md](roadmap.md)) and the design moved to
Design Lock V4 ([prototype](../design/DwellDesk%20Prototype%20V4.html)). This page maps
what was already built (up to commit `b41e91e`, 19 Dec) onto the new items, and sets the
order for the rest.

**How the prototype is used:** it is the design reference for look, words and screen flow.
The roadmap decides what is built and when. Prototype screens that no roadmap item asks for
in Phase 1 (announcements, visitors and technicians, warden task lists, check-in and checkout
inspections, electricity readings, vendor quotes, "Ask DwellDesk") are not built until a
roadmap item covers them.

**Words:** the code says organization / property / tenant. The new plan says account /
PG / resident. Mapping: **one PG = one property**; one owner account (organization) holds
many PGs. Screens say "PG" and "resident"; the database names stay.

## Item by item

Built = works and is tested locally (unit, pgTAP, e2e at 390px). Nothing is ticked yet:
the Definition of Done also needs it deployed to staging and demoed, and staging isn't
serving yet.

| New item | State | What exists | What the new plan adds or changes |
|---|---|---|---|
| 0.1 Repo and tooling | Built | Monorepo, strict TS, lint, Vitest, Playwright, CI | Staging deploy from `main` (Vercel setup in progress) |
| 0.2 Supabase projects | Built | Local dev; staging and prod in Mumbai. Staging has every migration up to `20261227000003` (27 Dec); prod has up to `20261220000005` (20 Dec) | **Staging waits for `20261227000004` and `20261227000005` ([rent proof](../specs/2026-12-27-rent-proof/spec.md)).** Prod waits for 23 files: `20261220000006`, `20261226000001` to `20261226000017` (WhatsApp; `20261226000007` is also needed by the warden's web pages), `20261227000001` ([long lists](../specs/2026-12-27-long-lists/spec.md)), `20261227000002` to `20261227000003` ([small repairs](../specs/2026-12-27-small-repairs/spec.md)) and the two for rent proof |
| 0.3 Design and shell | Built (19 Dec) | V4 tokens and fonts, wordmark, top bar, desktop sidebar, bottom nav under 900px, drawer sheet, toast; screens say PG and resident | Interim app icon until the icon question is settled |
| 0.4 External setup | Waiting on you | Gmail SMTP being set up | WhatsApp Business verification (new); SMS DLT for resident codes |
| 1.1 Sign in and create an account | Built (19 Dec) | Welcome (Sign in · Create an account), Who are you?, owner email + code + name, PG, area and city; "You already have an account"; "No account for this login"; the account decides where you land | Resident accounts come with the links (1.6, 1.7); mobile sign-in waits for SMS |
| 1.2 Owners, PGs and wardens | Built (19 Dec) | Many PGs per account with a switcher; wardens added by name + email + PG; "Not signed in yet"; first sign-in welcome; removal ends access at once and an open screen moves them out within a minute | — |
| 1.3 Setup in five steps | Built (19 Dec) | Your PG (type) → rent rules (chips) → floors, rooms, beds and standard rent per room size → wardens or "I manage it myself" → summary and Go live; resumes where you left off; a PG is hidden from owner and wardens until live; Add a PG uses the same steps | Enquiry QR on the live screen comes with 1.9 |
| 1.4 Bed board | Built (20 Dec) | Board with filters (All, Empty, Leaving, New, Maintenance, Rent due), warden view, room amenities under each room, joining-link holds, Fill this bed on an opening bed | — |
| 1.5 Tenancy model | Built | Tenants, tenancies, bed assignments (no double booking), terms; standard rents and room amenities (picked on the joining link) | — |
| 1.6 Existing residents: one link | Built (19 Dec) | Going live opens a 10-day residents' link (copy, WhatsApp message, printed poster); residents sign in, pick their own bed (taken beds greyed), add details, a family contact, ID photo and agree to rules; staff see "Waiting for you" with rent and deposit prefilled from the standard rent, "paid this month", Confirm / Not living here, Add or Empty per bed, Edit; owner locks: tenancies, this month's unpaid rent, deposits held, IDs moved over; progress card on owner home and warden Today; sheet import removed | Poster QR code needs a QR library (with 1.9) |
| 1.7 New tenants: bed link | Built (20 Dec) | Owner or warden picks an empty bed: rent and deposit prefilled from the standard and the deposit rule, moving-in date, amenities picked once per room, optional name and mobile → Link ready with the WhatsApp message; bed shows Link sent · held for 48 hours (stop or replace). Tenant sees the fixed terms first, signs in, four steps, You’re in. Everyone is active at once and waits for the owner’s Approve / Flag (since 26 Dec); a different rent is billed at the standard until approved. A booking can be cancelled before move-in. First rent bill comes from Create bills | “Open my page” comes with 1.16 |
| 1.8 ID upload pipeline | Built | One-time slot, checks, metadata stripped, owner-only 5-minute view, audit | — |
| 1.9 Desk QR enquiries | Built (20 Dec) | Enquiries screen (owner and wardens, from Rooms) with the desk QR: copy, WhatsApp, print poster. Public page shows free beds per room type with rent, amenities, deposit, notice, lock-in and rules; I’m interested (name, mobile, room type, month, visit time, unticked WhatsApp bed-alert opt-in stored with time and wording). New → Visit fixed → Visited → Link sent → Moved in; Send a joining link prefills 1.7 and the enquiry moves on by itself. QR drawn by a pure encoder in core (no dependency) | Scan one printed QR with a phone before the pilot |
| 1.10 Fill this bed | Built (20 Dec) | A set last day with nobody booked after makes the bed opening; owner home lists Opening beds → Fill this bed: opted-in enquiries for that room type with a ready WhatsApp message (logged, shows Sent, never someone who did not opt in), and a referral ask for the residents’ group with a reward picker (logged). Sent from the owner’s own WhatsApp | Rewards are applied by hand as a one-off credit; sending through a provider waits on 1.15 |
| 1.11 Billing engine | Built | Pure core, 98% branch coverage | Opening balances now come from the lock (1.6) |
| 1.12 Invoice job | Partly | Owner presses "Create bills" (idempotent) after a dry-run list of each bill; only what is missing, and no late fee twice, however long the history (27 Dec); one-off charges | Daily job waits on the worker host |
| 1.13 Rent proof | Rebuilt (27 Dec), [spec](../specs/2026-12-27-rent-proof/spec.md) | Residents pay at the desk. Resident sends a screenshot; warden records full or part cash; the resident confirms or disputes it; both reach the owner as one request. Owner approves (once, whatever is tapped) or flags with a reason; the warden replies. Sent and approved times on every payment, one receipt. Change rent or late fee with one message. A PG without a warden works alone. Month: collected + waiting + not paid = billed. Undo with a reason. Tenant details PDF for the owner | Older payments still waiting show as **Earlier entries**. Next release drops what the old site called |
| 1.14 Receipts | Partly | Numbered printable page on the tenant link and Rent tab | PDF waits on the worker host |
| 1.15 WhatsApp alerts | Built (26 Dec), nothing sent yet | The automatic messages (1.23), with buttons. Owner: payment to check, disputed cash, warden's reply, new resident, complaint open for 48 hours. Warden: payment flagged, cash claimed, new complaint. Resident: rent ready, bill updated, cash to confirm, rest due, approved, send again, complaint fixed. Queued in the database, sent through Meta's Cloud API as templates, delivery tracked, STOP/START | Meta account and template approval (docs/setup/whatsapp.md); residents receive nothing until they agree, on the joining form or their page |
| 1.16 Resident page | Built (20 Dec) | Residents sign in and land on /me: rent due, send the payment screenshot, confirm or dispute cash, receipts, complaints, deposit breakdown after leaving; several stays get a switcher. Give notice asks for a 6-digit code from their email first. Open my page from You’re in / You’re confirmed. Residents added by hand keep the personal link | — |
| 1.17 Complaints | Built | Open → in progress → fixed, reopen within 3 days, old ones on owner home | Wording ("fixing") to match V4 |
| 1.18 Notice and move-out | Built | Lock-in check, deposit ledger, settlement, refund, bed freed | — |
| 1.19 Owner home | Built (20 Dec) | Residents-week card while joining; Needs your decision (payments to check, notices, rates, bills, enquiries…); month collection; Opening beds with Fill this bed; wardens with status | — |
| 1.20 Privacy operations | Partly | Retention setting, owner deletes due ID photos and payment screenshots, CSV downloads with every row (27 Dec), audit | Automatic deletion waits on the worker; consent withdrawal waits on legal |
| 1.21 Observability | Not started | — | Needs a Sentry account and the worker host |
| 1.22 Pilot launch | Not started | — | — |
| 1.23 WhatsApp assistant | Tasks 1–13 of 14 built, release prepared (26 Dec); [decisions and specs](../specs/2026-12-26-wa-tasks-8-to-14-review.md), [going live](../setup/whatsapp-release.md) | One phone per person for all their PGs; one owner and one owner-chosen warden per PG, held by the database; messages saved before Meta is answered, handled in order, one reply each, four tries; Supabase's scheduler wakes the app each minute only when something waits; no alert missed: tried until delivered or dealt with, 9 am to 8 pm, undelivered ones on the home page; message text cleared after 90 days; six answers (today, rent due, empty beds, a resident or room, complaints, cash with warden) with the same figures as the web; wardens see what each resident owes, on WhatsApp and the web, never a total; a menu on every reply, buttons for choices, and Change PG, where each button belongs to the PG it was sent for; record cash and complaint fixed are shown back with Confirm and Cancel and saved once; the owner approves or flags new residents by button, and opens payments on the web (27 Dec); all with the web's own functions, and the web says "via WhatsApp", who and when; automatic messages (sixteen templates) whose buttons act or open the right page, one per event; residents can't ask questions, only answer "is it working now?"; residents agree with their own box or switch, and STOP or a switch ends messages at once; three switches per PG and two for all; Meta's daily limit is counted, with 30 places kept for approvals; four failed tries, then one email without names or amounts; a founder page (`/founders`) with what failed and Try again, what wasn't understood, each PG's use and all switches; at most 20 messages a minute from one person; an email to founders when messages fail or wait or a PG's use is unusual; load tested on our own computer with 500 PGs, and every button tried against another PG; every morning each PG's WhatsApp figures are compared with the website's; the website's long lists, which had to be repaired before every PG gets it, are (27 Dec) | Task 4's test with three owners (needs the Meta test number); task 5 (understanding messages) isn't proven until it passes on 100 real messages from owners and wardens; Meta app, number and keys; a public privacy page, which Meta asks for; a second mailbox for the emails; the lawyer reads the privacy line. Full list: [checklist K](../setup/manual-checklist.md) |

## Order for the rest

Pilot target is 25 Jan 2027, five weeks away. Each step gets its spec first, as before.

1. **Design V4 and words (0.3).** Every screen changes, so do it first and build the new
   screens once.
2. **Accounts (1.1, 1.2).** Welcome and create-account paths, owner details, warden name and
   welcome, resident accounts by email.
3. **Setup wizard and go-live (1.3, 1.5).** Standard rent per sharing type, room amenities,
   hidden until live.
4. **Existing residents' week (1.6).** Residents' link, check, room board, lock with opening
   balances. Retires the sheet import.
5. **Bed joining link (1.7).** Hold, terms first, resident account, rate approval.
6. **Resident page behind sign-in (1.16).**
7. **Enquiries and Fill this bed (1.9, 1.10).** Using WhatsApp share links with a log until
   1.15.
8. **Cash handover and owner home (1.13, 1.19).** The handover was replaced by rent proof on 27 Dec.
9. **WhatsApp (1.15, 1.23).** Built on 26 Dec, on Meta's API directly. Waits for the list in
   [checklist K](../setup/manual-checklist.md).
10. **Worker jobs, monitoring and launch (1.12, 1.14, 1.20, 1.21, 1.22)** once the host is chosen.

## Changes to `mission.md`

The mission was written for the 9 Dec plan. Updated on 19 Dec to match the 18 Dec decisions:
residents have accounts on the website (still no app), the residents' link replaces import,
owner approval only for a different rent, enquiries and Fill this bed are in, WhatsApp
alerts are in Phase 1, pricing is a flat monthly price per PG in size tiers. The domain
rules are unchanged.
