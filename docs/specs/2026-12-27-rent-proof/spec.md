# Rent proof, cash, flags and tenant PDF

The owner's request is kept as written in [changes.md](changes.md) (27 Dec 2026); its screens are in the
owner's `dashboard.html`. "Verify the logic and implement it" is the go-ahead. This file says how it fits
DwellDesk and what the check of its logic changed. The owner also approved the PDF library and the
deletion of screenshots with the ID photo.

## How it works

- **The amount of an online payment isn't known until the owner approves.** `payments` needs an amount and is
  insert-only, so what was sent waits in `rent_requests`: one open request per bill, holding the warden's cash
  entry, the tenant's word on it, the screenshots, the flag and the reply. Approving writes the `payments` rows.
- **Per bill, not per tenant.** A payment now names its bill (`payments.invoice_id`). `invoice_balances` gives a
  bill its own payments first; money without a bill (older payments, and anything over) still clears the oldest first.
- **History.** Every step is a row in `bill_events` (insert-only). A payment keeps `sent_at` and
  `decided_at`; no function changes them.
- **One place for the rules:** the view `bill_status` works out the state, what the screenshot should show, and
  how much is waiting or due. The web and WhatsApp both read it. `total = paid + waiting + due` for every bill.
- **Approving names the version the owner was looking at.** If the warden corrected the cash or the tenant sent
  something meanwhile, the owner is asked to look again. A second tap on Approve does nothing.

## What the check of the logic found

| # | In the file | Decision |
|---|---|---|
| 1 | "Approve at any time without the reply" and "a disputed cash entry can't be approved before the warden replies" | The dispute wins. If the PG has lost its warden since, the owner can approve |
| 2 | A tenant can say "I paid cash" when they didn't; the file has no way to turn that down | **Ask to send again** also works without a screenshot: the bill goes back to Not paid and the tenant is told |
| 3 | After "Ask for another screenshot" the prototype offers "Approve ₹0" | The owner can still approve in full (they found the money), or the cash alone if there is some |
| 4 | Rent lowered below the cash already taken: the prototype drops the difference | All the cash is recorded; what is over counts towards the next bill |
| 5 | "Only December" / "December onwards" for a month they joined part-way | The owner enters the monthly rent; a part month is worked out by days, as every bill is |
| 6 | A removed late fee would come back with the daily late-fee rule | Once removed, no more late fees on that bill |
| 7 | "No late fee if proof was sent on or before the due date" | Days are counted up to the day it was sent, while it is open. Full cash recorded by the warden counts as sent |
| 8 | A tenant with several unpaid bills (rent, electricity, deposit) | Each bill has its own payment and status |
| 9 | Cash and a screenshot are two payments; one bill should have one receipt | One receipt for the request, with both parts on it. Undoing one undoes both |
| 10 | No warden, short screenshot | The owner takes the rest with **I received cash** and then approves the screenshot for what is left |
| 11 | The warden recorded cash for the wrong tenant | They can remove the entry until it is approved |
| 12 | "Correct the rotation of phone photos": today the upload deletes the photo's rotation mark with its location | Uploads keep only the rotation mark. **Photos stored before this can't be turned automatically** |
| 13 | The tenant's screenshot shows bank details | Only the owner can open it (logged, 5-minute link); the warden sees the flag and the note |
| 14 | A move-out settled while a payment waits | Refused until it is dealt with; a request for another screenshot with no cash is closed |

Other choices: rent collected per month is by bill (rent and charges, deposits apart). Owners record cash only;
online always needs the tenant's screenshot. "Rent is ready" on WhatsApp keeps its 3-day spread before the due
date, because of Meta's daily limit; the tenant's page shows it at once.

## WhatsApp

Payments are decided on the web, where the screenshot is: the messages of the file's table open the right page.
"Approve" and "Send back" in WhatsApp stay for new residents only (Approve, Flag). Typing "Rahul gave 6,000" still
works and goes through the same cash rules, to the oldest unpaid bill. Templates: `payment_to_check`,
`cash_wrong`, `flag_reply` (owner); `payment_flagged`, `cash_claimed` (warden); `rent_due`, `bill_updated`,
`cash_to_confirm`, `cash_rest_due`, `payment_approved`, `cash_approved`, `proof_again` (tenant). None was sent to
Meta yet, so names and wording could change freely.

## New libraries (approved by the owner, 27 Dec 2026)

`pdf-lib` and `@pdf-lib/fontkit` (MIT) and Noto Sans (OFL), used only by the tenant details PDF. They run inside
the app; nothing is sent anywhere. Reason: an uploaded PDF must keep all its pages, which a print page can't do.

## Going live

The database goes first, so today's site must keep working on it: nothing it calls is dropped. Its pending
payments stay in the owner's list as **Earlier entries** until decided. UPI IDs are deleted at once and can't be
saved again. The next release drops `upi_id`, `payee_name`, `record_payment` for wardens,
`tenant_submit_payment` and the handover functions.

## Privacy

Screenshots go in a private bucket `proofs`, path `org/<org>/proofs/<uuid>`, 5 MB, JPEG or PNG. They are deleted
with the ID photo's date and button. The privacy notice says so (new version). The PDF is made on request, never
stored, owner only, and logged together with each document in it.
