# Mission

> Product spec for DwellDesk. Read this before planning or building any feature. When code and this file disagree, ask before changing either.

## Pitch

DwellDesk is a simple, mobile-first web app that runs the monthly cycle of an Indian PG or hostel: fill a bed, collect rent, fix complaints, settle move-outs. It keeps tenant data private to the owner.

## Who it's for

| User | Who they are | What they need |
|---|---|---|
| **Owner** (primary buyer) | Runs 30–200 beds across 1–3 buildings, often aged 35–60, uses WhatsApp and Excel today, phone-first | Know who hasn't paid, which beds are empty, what needs them today. Trust that staff can't leak tenant data. |
| **Warden** (staff) | Lives on site, handles daily operations, low tech comfort, English is fine for v1 | Send joining links, record cash, fix complaints. Few screens, big buttons. |
| **Tenant** | Student or young professional, 18–30, on a budget Android phone | Join without installing an app, see what they owe, pay by UPI, raise complaints. |

## The problem

- Rent, KYC and move-ins pile up between the 25th and the 5th of each month, tracked in registers, Excel and WhatsApp.
- Tenant ID photos sit on staff phones and in WhatsApp chats with no control.
- Money leaks quietly: partial UPI payments nobody chases, unbilled electricity, beds left empty after someone leaves.
- Existing apps (e.g. RentOk) do a lot, and owners find them complicated.

## Differentiators

1. **Only what's necessary.** Every feature must pass: "does an owner need this in month one?" Fewer screens, each action in a few taps.
2. **No app for tenants.** A personal link opens a fast mobile web page.
3. **Owner owns the data.** Strict isolation between businesses, wardens see only what they need, every ID view is logged, nothing is sold or shared.
4. **Money is exact.** Every rupee is traceable from charge to payment to receipt.

## Core features (Phase 1)

1. Property setup: buildings, floors, rooms, beds; import existing tenants
2. Tenant onboarding by WhatsApp link, ID upload, consent, owner approval
3. Monthly invoices, pro-rata first month, one-off charges
4. Payments: UPI link to owner's UPI ID, tenant submits UPI reference, warden records cash, owner confirms, receipts
5. Bed board (vacant / reserved / occupied / on notice / blocked) and overdue list
6. Complaints with status
7. Notice, lock-in check, deposit settlement, move-out
8. Owner home: today's to-dos and month's collection

Later phases are in `roadmap.md`.

## Product principles (apply to every screen)

- **Plain words.** Write "Rent due", "Waiting for your OK", "On notice". Never show "KYC", "ledger", "UTR", "DPDP", "RBAC" or "vault" to users. Use "UPI reference number" instead of "UTR".
- **One main action per screen.** A full-width button at the bottom.
- **Readable.** Body text ≥ 16px, tap targets ≥ 44px, colour always paired with a word.
- **Fast on cheap phones.** Tenant page loads in under 3 seconds on 4G.
- **Indian formats.** ₹1,10,500, "5 Jan", phone as +91 98765 43210.
- **Hide, don't lock.** If a role can't use something, it isn't on their screen. No "locked" placeholders.
- **Brand:** DwellDesk logo + PG name + location on every screen header.

## Domain rules (invariants the code must never break)

1. **Tenant isolation:** no user ever sees another organization's data. Enforced by Postgres RLS, not only by the app.
2. **Roles:** wardens never see money totals, profit, ID documents, bulk tenant lists or exports, and never approve their own payment entries.
3. **No ID numbers stored.** No Aadhaar number (full or masked) or any ID number in any column, log, PDF or analytics event. Store ID type + image only.
4. **Bed status is derived** from bed assignments, never stored. A bed can't have overlapping assignments (DB constraint).
5. **Money is integer paise.** No floats anywhere in money paths.
6. **Financial records are append-only.** Charges, payments, allocations and deposit movements are never updated or deleted, only reversed by a new row.
7. **Nothing counts as collected until the owner confirms it.**
8. **A UPI reference can't be used twice** within an organization.
9. **Invoice generation is idempotent:** one invoice per tenancy per period.
10. **History is never rewritten.** Rent changes and room transfers create new dated rows.
11. **Every ID view, approval, payment confirmation and export writes an audit log entry.**
12. **Business dates use Asia/Kolkata.** Months follow the calendar, not "30 days".

## Glossary

| Term | Meaning |
|---|---|
| Organization (org) | One PG business; the isolation boundary |
| Property | A building |
| Bed | The unit that is rented |
| Tenancy | One tenant's stay, from joining to move-out |
| Bed assignment | A tenancy on a specific bed for a date range (status reserved or active) |
| Tenancy term | The rent and add-ons agreed from a date |
| Invoice / invoice line | A bill for a period / one charge or credit on it |
| Payment / allocation | Money received / the part of it applied to an invoice line |
| Deposit ledger | Movements of the security deposit (received, deduction, refund, forfeit) |
| Joining link (invite) | One-time link for a vacant bed that starts onboarding |
| Tenant link | A tenant's personal page link for rent and complaints |
| Rush window | 25th to 5th of each month, when most move-ins and payments happen |

## Business model

SaaS per PG: ₹699 (onboarding, payments, complaints), ₹1,299 (+ operations), ₹1,899 (complete, incl. insights and AI later), plus GST and a ₹5,000–10,000 one-time setup fee. Owners pre-commit, then get a 1-month free trial. Pricing is a hypothesis; keep plan gating configurable.

## Success measures for the pilot

- Pilot owners run the February rent cycle (25 Jan – 5 Feb 2027) in DwellDesk.
- A 30-bed property is set up, existing tenants included, in under 30 minutes.
- A new tenant finishes onboarding in under 3 minutes.
- At least 3 owners agree to pay after the trial.

## Non-goals

Payment gateway or auto-reconciliation (Phase 1.1) · WhatsApp Business API (1.1) · AI assistant (Phase 2) · native apps · Aadhaar e-KYC / OCR · mess inventory · biometric or lock hardware · visitor passes · accounting/GST filing · marketplace or lead reselling · Hindi (Phase 2).
