# Mission

> Product spec for DwellDesk. Read this before planning or building any feature. When code and this file disagree, ask before changing either.

## Pitch

DwellDesk is a simple, mobile-first web app that runs the monthly cycle of an Indian PG or hostel: fill a bed, collect rent, fix complaints, settle move-outs. It keeps tenant data private to the owner.

## Who it's for

| User | Who they are | What they need |
|---|---|---|
| **Owner** (primary buyer) | Runs 30–200 beds across 1–3 buildings, often aged 35–60, uses WhatsApp and Excel today, phone-first | Know who hasn't paid, which beds are empty, what needs them today. Trust that staff can't leak tenant data. |
| **Warden** (staff) | Lives on site, handles daily operations, low tech comfort, English is fine for v1 | Send joining links, record cash, fix complaints. Few screens, big buttons. |
| **Tenant** | Student or young professional, 18–30, on a budget Android phone | Join without installing an app, see what they owe, send proof of payment, raise complaints. |

## The problem

- Rent, KYC and move-ins pile up between the 25th and the 5th of each month, tracked in registers, Excel and WhatsApp.
- Tenant ID photos sit on staff phones and in WhatsApp chats with no control.
- Money leaks quietly: part payments nobody chases, unbilled electricity, beds left empty after someone leaves.
- Existing apps (e.g. RentOk) do a lot, and owners find them complicated.

## Differentiators

1. **Only what's necessary.** Every feature must pass: "does an owner need this in month one?" Fewer screens, each action in a few taps.
2. **No app to install.** Residents join through a link and use a fast mobile web page, signed in with a code.
3. **Owner owns the data.** Strict isolation between businesses, wardens see only what they need, every ID view is logged, nothing is sold or shared.
4. **Money is exact.** Every rupee is traceable from charge to payment to receipt.

## Core features (Phase 1)

1. Sign in and create an account; one owner account can hold many PGs; wardens added by email
2. PG setup in five steps (rooms, beds, standard rent per sharing type), then go live
3. Existing residents join through one residents' link; staff fill rent and deposit, confirm, and the owner locks the list
4. New residents join through a bed link with fixed terms, ID photo and consent; they move in, and the owner approves each one
5. Desk QR enquiries, and "Fill this bed" when someone gives notice (opted-in enquiries and referrals only)
6. Monthly bills, pro-rata first month, one-off charges
7. Rent proof: residents pay at the desk (the PG's own QR, or cash). The resident sends a screenshot, the warden records cash, the owner checks and approves or flags, one receipt. DwellDesk takes no payments and keeps no UPI ID
8. Bed board (vacant / reserved / occupied / on notice / blocked) and overdue list
9. Complaints with status
10. Notice, lock-in check, deposit settlement, move-out
11. WhatsApp alerts with quick buttons that update the same records as the website
12. Owner home: decisions waiting, the month's collection, beds opening

Later phases are in `roadmap.md`.

## Product principles (apply to every screen)

- **Plain words.** Write "Rent due", "Waiting for approval", "On notice". Never show "KYC", "ledger", "UTR", "DPDP", "RBAC" or "vault" to users.
- **One main action per screen.** A full-width button at the bottom.
- **Readable.** Body text ≥ 16px, tap targets ≥ 44px, colour always paired with a word.
- **Fast on cheap phones.** Tenant page loads in under 3 seconds on 4G.
- **Indian formats.** ₹1,10,500, "5 Jan", phone as +91 98765 43210.
- **Hide, don't lock.** If a role can't use something, it isn't on their screen. No "locked" placeholders.
- **Brand:** DwellDesk logo + PG name + location on every screen header.

## Domain rules (invariants the code must never break)

1. **Tenant isolation:** no user ever sees another organization's data. Enforced by Postgres RLS, not only by the app.
2. **Roles:** wardens never see money totals, profit, ID documents, bulk tenant lists or exports, and never approve their own payment entries. They do see what each resident owes, one by one.
3. **No ID numbers stored.** No Aadhaar number (full or masked) or any ID number in any column, log, PDF or analytics event. Store ID type + image only.
4. **Bed status is derived** from bed assignments, never stored. A bed can't have overlapping assignments (DB constraint).
5. **Money is integer paise.** No floats anywhere in money paths.
6. **Financial records are append-only.** Charges, payments, allocations and deposit movements are never updated or deleted, only reversed by a new row.
7. **Nothing counts as collected until the owner approves it.** Every paid bill shows when the proof was sent and when it was approved; nobody can change either time.
8. **The same cash is counted once**, whoever enters it. A resident never types an amount; whoever takes the cash does. Cash the resident disputes can't be approved before the warden replies.
9. **Invoice generation is idempotent:** one invoice per tenancy per period.
10. **History is never rewritten.** Rent changes and room transfers create new dated rows.
11. **Every ID view, approval, payment confirmation and export writes an audit log entry.**
12. **Business dates use Asia/Kolkata.** Months follow the calendar, not "30 days".

## Glossary

| Term | Meaning |
|---|---|
| Organization (org) | One owner account; the isolation boundary. Holds one or more PGs |
| Property | One PG (shown as "PG" on screen) |
| Bed | The unit that is rented |
| Tenant / resident | A person staying at the PG (screens say "resident") |
| Tenancy | One resident's stay, from joining to move-out |
| Bed assignment | A tenancy on a specific bed for a date range (status reserved or active) |
| Tenancy term | The rent and add-ons agreed from a date |
| Invoice / invoice line | A bill for a period / one charge or credit on it |
| Payment / allocation | Money received / the part of it applied to an invoice line |
| Deposit ledger | Movements of the security deposit (received, deduction, refund, forfeit) |
| Joining link (invite) | One-time link for a vacant bed with fixed terms, held for 48 hours |
| Residents' link | One link per PG for existing residents during the switch-over week |
| Enquiry | Someone interested in a bed, from the desk QR |
| Resident page | A resident's own page for rent, receipts, complaints and notice |
| Rush window | 25th to 5th of each month, when most move-ins and payments happen |

## Business model

A flat monthly price per PG in size tiers (for example up to 50 beds, 50–150, 150+), plus GST. Tiers and prices are still open; keep plan gating configurable. A success fee for filled beds may come in Phase 2.

## Success measures for the pilot

- Pilot owners run the February rent cycle (25 Jan – 5 Feb 2027) in DwellDesk.
- A 30-bed PG goes live in under 10 minutes on a phone.
- A 60-bed PG's existing residents are confirmed and locked within one week, with under 15 minutes of the owner's own time.
- A new tenant finishes onboarding in under 3 minutes.
- At least 3 owners agree to pay after the trial.

## Non-goals

Payment gateway or auto-reconciliation (Phase 1.1) · AI assistant and voice notes (Phase 2) · ID photos over WhatsApp · public PG search (Phase 1.1) · native apps · Aadhaar e-KYC / OCR · mess inventory · biometric or lock hardware · visitor passes · accounting/GST filing · marketplace or lead reselling · Hindi (Phase 2).
