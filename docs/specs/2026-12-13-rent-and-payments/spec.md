# Rent bills and payments

Roadmap **1.11 Invoice generation** and **1.12 Payments** (owner and warden parts; the tenant
parts arrive with the tenant page, 1.15). Also finishes the "rent due" filter of 1.4.

## Goal

The owner sees, every month, what each tenant owes, records or confirms money, and knows who
hasn't paid. Every rupee is traceable from charge to payment.

## Decisions

- **Bills are created by the owner's session, not a background worker (for now).** The Rent
  screen shows a preview of the bills due ("Bills ready: 24 tenants, ₹2,31,000") and a
  *Create bills* button (it also adds late fees owed). Opening a screen never creates
  anything; pressing twice creates nothing new. Reason: the service-role key is banned from
  `apps/web`, worker hosting is an open question, and the pilot must cost nothing. When
  `apps/worker` exists it calls the same `buildDueBills` logic on a schedule.
- **When a bill is created:** from 7 days before its period starts (so February bills appear
  on 25 Jan, the start of the rush window). Calendar mode is due on the property's due day;
  anniversary mode is due on the period's first day (core `dueDateFor`).
- **What is billed:** periods overlapping the stay from `bill_from` (defaults to the join
  date; imports set it later) to the move-out date. Lines come from core `buildInvoice`
  (rent + add-ons split at every rent change and bed move, rounded per line).
- **Payments are applied oldest bill first, worked out from the rows (no allocation table).**
  `invoice_balances` orders a tenancy's bills by due date and spreads its confirmed payments
  over them. Money beyond what is billed shows as *Advance* and is used by the next bill
  automatically. Core `allocateOldestFirst` is the same rule in TypeScript, with property
  tests. Reason: no stored allocations to keep in step when a payment is rejected later.
- **Late fees** are added as dated `late_fee` lines on the overdue bill whenever bills are
  created, for the difference between the fee owed today (core `lateFeeFor`) and fees already
  charged; one late-fee line per bill per day (unique index), so repeating is harmless.

## Data

- `tenancies.bill_from date` (null = join date).
- `invoices`: tenancy, kind (`rent`, `one_off`, `opening`), period from/to (rent only),
  due date. Unique (tenancy, period_from): one rent bill per tenancy per period (rule 9).
- `invoice_lines`: kind (`rent`, `addon`, `one_off`, `late_fee`, `opening`, `credit`), text,
  dates, amount in paise (whole rupees; `credit` is negative and points at the line it
  cancels, once).
- `payments`: amount, method (`upi`, `cash`), UPI reference (stored upper-case, no spaces),
  paid on, note, status (`pending`, `confirmed`, `rejected`), who recorded it and as which
  role, who decided and when. Unique (org, UPI reference) unless rejected (rule 8).
- `deposit_ledger`: deposit movements (`received`, `deduction`, `refund`, `forfeit`), all
  positive amounts; used by import (1.6) and move-out (1.17).
- Views (security invoker, so RLS applies): `invoice_balances` (total, paid, outstanding per
  bill) and `tenancy_balances` (billed, paid, due, advance, oldest unpaid due date).

All financial tables: insert-only for the functions below, select for the owner only.
Wardens see only the payments they recorded themselves. No updates or deletes, except the
status fields of `payments`, which only `decide_payment` changes (audited).

## Functions (security definer, audited)

| Function | Who | What |
|---|---|---|
| `create_rent_invoice(tenancy, from, to, due, lines)` | owner | Inserts a rent bill and its lines; returns null if that period is billed already |
| `add_late_fee(invoice, amount, as_of)` | owner | Adds a late-fee line; no-op if one exists for that day |
| `add_charge(tenancy, description, amount, due)` | owner | One-off bill with one line |
| `cancel_line(line, reason)` | owner | Adds a credit line cancelling a charge |
| `record_payment(tenancy, amount, method, ref, paid_on, note)` | owner → confirmed; warden → waits for owner | Wardens only for tenants in their buildings |
| `decide_payment(payment, confirm, reason)` | owner | Confirm or reject a waiting payment; also "This money didn't come" on a confirmed one |

## Screens

- **Owner › Rent** (new tab): month summary (collected this month, still due, overdue);
  *Waiting for your OK* (confirm / reject); *Bills ready* preview with *Create bills*;
  *Who owes* list (name, room, amount, how late) → tenant sheet with bills and lines,
  *Record payment*, *Add charge*, *Cancel a charge*.
- **Bed board:** the owner's *Rent due* filter.
- **Warden › Cash** (new tab): record cash or UPI for a tenant in their building; their own
  recent entries with status (*Waiting for owner's OK*, *Confirmed*, *Not accepted*). No
  totals anywhere.

## Done when

- Creating bills twice creates no duplicates; a sample month reconciles to the rupee
  (pgTAP + unit tests).
- A warden can't read bills, lines, balances or other people's payments, and can't confirm.
- A UPI reference can't be used twice unless the first was rejected.
- 390px: owner creates bills, records a payment, confirms a warden's cash entry.
