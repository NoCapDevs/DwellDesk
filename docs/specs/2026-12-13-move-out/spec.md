# Notice and move-out

Roadmap **1.17**: notice with planned date and lock-in/notice check; deposit ledger;
settlement (deposit − dues − itemized deductions); refund record; bed freed.

## Notice

- **Owner** sets the leaving date from the bed board (as in 1.5). The day it is first set is
  recorded as the day notice was given.
- **Tenant** gives notice from their link: picks a leaving date (today to 6 months ahead). This is
  a *request*: the owner confirms it (sets the leaving date) or dismisses it. The owner's OK is
  the step-up the roadmap asks for until phone OTP exists (sign-in by phone is off to keep the
  first PG free). The tenant can withdraw a request before it is confirmed. Notice counts from the
  day the tenant asked.
- **Check** (advice only, `noticeCheck` in core): days of notice given against the building's
  notice days, and whether they leave inside the lock-in (join date + lock-in months). The
  settlement form suggests a *Short notice* deduction of that many days at monthly rent ÷ 30,
  rounded half-up to rupees; the owner can change or remove it.

## Settlement (owner only, once, on or after the last day)

`settle_move_out(tenancy, deductions[], refund method, reference)`, all or nothing:

1. Refused if: no leaving date, the leaving day hasn't come, already settled, or payments are
   waiting for the owner's OK. The screen also asks the owner to create any bills still due up to
   the leaving day first.
2. Deductions (up to 10, each with a reason and whole-rupee amount) become one bill due on the
   last day.
3. Deposit held = received − (deductions + refunds + forfeits) in the deposit ledger.
4. Owed = unpaid bills (now including the deductions). The deposit pays `min(held, owed)`: a
   confirmed payment with method *From deposit* (it clears bills the usual way and never counts as
   collected) plus a ledger *deduction*.
5. The rest of the deposit is a ledger *refund* with method (UPI, cash, bank) and optional
   reference. If the deposit wasn't enough, the rest stays owed and shows on the Rent tab.
6. A `settlements` row keeps the numbers (checked: from deposit + refund = held; from deposit +
   still owed = dues + deductions). Audited. The leaving date is locked after this.

The bed is freed by the leaving date itself (the assignment ends that day), as in 1.4.

## Screens

- **Owner › Beds › tenant › Move-out and deposit** (`/owner/beds/move-out/[tenancy]`): leaving
  date and the check; a tenant's request to confirm or dismiss; the settlement form with a live
  preview (*Give back ₹X* / *Still owes ₹Y*); after settling, the summary.
- **Owner home:** *N notices to confirm*.
- **Tenant page:** *Leaving*: give notice (with the notice days), waiting for the PG, the leaving
  date, and after settlement how the deposit was used.
- Wardens see none of this (money).

## Done when

- Core tests for the check, the short-notice charge and the settlement maths (property test: it
  always balances).
- pgTAP: request, withdraw, confirm; settle once; warden refused; refund needs a method; small
  deposit leaves the rest owed; tenant sees the result.
- 390px: tenant gives notice → owner confirms → settles → tenant sees the refund.
