# Cash handover report (roadmap 1.13)

Wardens collect cash through the month and hand it to the owner in one go. Today they enter
payments one at a time; the handover report lets them write down several at once and the owner
confirms them together.

## Warden (Cash tab)

- **Hand over cash**: rows of resident + amount (+ the day it was received, default today),
  add as many rows as needed (up to 40), the day handed over, an optional note. No total is shown
  (domain rule: wardens never see money totals). Sending makes one pending cash payment per row,
  grouped as one handover.
- Their handovers list shows each with its rows and status (Waiting for OK / Confirmed / Some not
  accepted), without totals.

## Owner

- Owner home to-do and Rent tab card: "Cash from Ramesh: ₹12,000 (4 payments) · handed over 20 Dec".
- **Confirm all** confirms every pending row (oldest-first allocation as usual), or open it and
  confirm / reject rows one by one (existing payment decisions).

## Data

- `cash_handovers` (org, property, handed_by, handed_on, note); `payments.handover_id`.
- `record_cash_handover(property, handed_on, items jsonb, note)`: wardens of that PG only; each item
  {tenancy_id, amount, paid_on}; cash only; same checks as `record_payment`; all or nothing.
- `confirm_cash_handover(id)`: owner; confirms every pending payment in it through `decide_payment`.
