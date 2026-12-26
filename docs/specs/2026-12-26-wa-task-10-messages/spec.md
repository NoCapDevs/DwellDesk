# WhatsApp assistant, task 10: the nine automatic messages

**Status: built 26 Dec 2026, after the owner said to start.** Not yet tried on a real phone.
Plan: [`dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 10.
All decisions for tasks 8 to 14: [review page](../2026-12-26-wa-tasks-8-to-14-review.md).

## Goal

DwellDesk sends the nine messages in the plan, and no others.
**Done when** one event sends one message, and every button works.

Residents receive nothing until they agree, which is built in task 11. Until then, tests agree for them.

## Decisions to approve

**5. A resident's "proof" is their UPI reference number.** Residents send that today, not a picture.
**View proof** becomes **View payment**, which opens the reference on the web. Picture uploads would be a
separate feature.

**6. The message about a resident giving notice stops.** It exists today but isn't among the nine. Notices
still show on Home, and the Today answer counts them. The cost is that an owner who doesn't look may learn
of a leaving date late. The other choice is to keep it as a tenth message and an 11th template.

**7. Payment messages give the amount, not the month.** A payment clears the oldest dues first, so one
payment can cover two months or part of one. "Your December payment" could be wrong. `rent_due` keeps its
month, because it is about one bill.

**8. A resident's button opens their page without signing in**, like the private link owners share on
WhatsApp today. It goes to the mobile number on their account, so a wrongly typed number would let someone
else see that page. Asking them to sign in is safer but adds an email code to every payment.

**9. Rent messages go only for bills the owner has made.** Bills are made when the owner taps "Create
bills". They don't make themselves. If the owner forgets, no rent message goes. Making bills automatically
is a separate roadmap item, and I suggest it next.

## The ten templates

Meta refuses text that starts or ends with a filled-in value, and three of the plan's texts start with one.
Those are reworded, along with the changes from decisions 5 and 7. The rest is the plan's text.

| Template | To | Text | Buttons |
|---|---|---|---|
| `cash_approval` | Owner | Payment to check at [Skyline PG]: [Suresh] recorded [₹6,000 cash] from [Rahul, room 204]. Approve only after you receive the money. | Approve, Send back |
| `proof_approval` | Owner | Payment to check at [Skyline PG]: [Karan, room 204] says they paid [₹9,500] by UPI, reference [412345678901]. Check your bank or UPI app before approving. | Approve, Send back, View payment |
| `new_tenant` | Owner | New resident at [Skyline PG]: [Aditi], room [101]. Rent [₹10,500], standard rent [₹10,500], deposit [₹21,000], moving in [1 Jan]. View the details before approving. | Approve, Flag, View details |
| `complaint_late` | Owner | A complaint from room [204] at [Skyline PG] has been open for more than 48 hours: [geyser not working]. Open it to see the details. | View complaint |
| `complaint_new` | Warden | New complaint from room [204] at [Skyline PG]: [geyser not working]. Update it when the work is done. | Mark fixed, View complaint |
| `cash_sent_back` | Warden | The owner sent back your entry of [₹6,000] from [Rahul, room 204] at [Skyline PG]. Reason: [amount is wrong]. Open the entry to correct it. | View entry |
| `rent_due` | Resident | Hi [Karan], your [December] rent for [Skyline PG] is [₹9,500], due by [5 Jan]. Open the bill to pay and send proof. | View bill |
| `payment_approved` | Resident | Hi [Karan], your payment of [₹9,500] at [Skyline PG] is approved. Your receipt is ready. | View receipt |
| `payment_sent_back` | Resident | Hi [Karan], your payment of [₹9,500] at [Skyline PG] was sent back. Reason: [amount is wrong]. Open the bill to send it again. | Send again |
| `complaint_fixed` | Resident | Hi [Karan], your complaint about [geyser not working] is marked as fixed. Is it working now? | Yes, fixed; Not fixed |

**Settle the final web address before submitting these.** Meta fixes the address in each button. Moving to
another domain later means submitting them again.

## When each one goes

| Template | Event |
|---|---|
| `cash_approval` | A warden records a payment. A handover sends one message: "[₹27,000 cash] from [3 residents]". For it, Send back links to the web |
| `proof_approval` | A resident sends a UPI reference |
| `new_tenant` | Someone joins through a joining link |
| `complaint_new` | A resident or the owner raises a complaint, or a resident reopens one. To the owner if no warden is linked, as today |
| `complaint_late` | 48 hours after it was raised or last reopened, still not fixed. Once |
| `cash_sent_back` | The owner sends back a warden's entry |
| `rent_due` | Once per bill, over the 3 days before the due date, each resident on a fixed one of the 3. A bill made late goes the same day, up to the due date. Nothing goes if advance money has paid it. The amount is what is left on that bill |
| `payment_approved` | A payment gets its receipt, however it was recorded |
| `payment_sent_back` | The owner sends back a payment the resident sent |
| `complaint_fixed` | A complaint is marked fixed |

- 9 am to 8 pm, India time. Night events wait until morning.
- Approvals go first, then warden and resident updates, then rent.
- Just before sending, each message is checked again. If it has been dealt with, it isn't sent.
- Nobody gets a message about something they did themselves.
- A complaint's own words are used, cut at 100 characters, with phone numbers and web links removed.

## Buttons

- **Approve, Send back, Flag and Mark fixed** are the actions from task 9, with the same checks.
- **View** buttons carry a random code, never a name or number. The database keeps only a scrambled copy.
  An owner's or warden's code needs sign-in and works only for that person. A resident's lasts 30 days, and
  stops if the owner cancels their private link.
- **Not fixed** reopens the complaint, as on the resident's page, up to 3 days after it was marked fixed.
  After that, it says to raise a new one. **Yes, fixed** says thanks and is noted in the audit log.
- **Residents can't ask questions.** Anything they type gets a link to their page, at most once a day.

## How it works

- The five old templates are replaced. None was submitted to Meta. The queue, the sender, the retries and
  the search for missed messages stay as built in tasks 2 and 3.
- The plan puts this in `apps/worker`. As agreed in task 2, the web app does the work, woken by Supabase.
- `wa_messages` learns to hold a message for a resident as well as for a linked owner or warden.
- A new page, `/w/<code>`, checks the code and opens the right place.
- `scripts/wa-templates.mjs` submits the ten with their buttons. The setup guide is updated.

## Settled while building

- **Mark fixed** on a message works in one tap (decision 1). Typed "204 fixed" still asks first.
- **Send back** on a handover shows the handover with a link to the web, where single entries can be sent back.
- A rent message also waits while a payment that would clear the bill is waiting for the owner. If the owner
  sends that payment back before the due date, the message goes.
- News that is more than 3 days old (approved, sent back, fixed) isn't sent any more.
- `wa_residents` holds who agreed and when. It is empty until task 11, so residents receive nothing.
- A resident's code also stops when their mobile number changes.
- A complaint now keeps when it was raised or last reopened, and by whom. The 48 hours start there.
- Someone who opens a View button signed out signs in and then lands on the right page.

## Tests

- Each event sends one message to the right person, even when it is saved twice, the app restarts, or the
  search for missed messages finds it again.
- Every button on every template works; and works again after the item was handled elsewhere.
- Bills made 10 days, 2 days and 0 days before the due date, and after it; part-paid and paid bills.
- 8:59 am, 9:00 am, 7:59 pm and 8:00 pm. Codes that are expired, made up or someone else's.
- A resident who types "rent due" gets only the link to their page.
- Every template is within Meta's limits, with the longest names.

## Not in task 10

Agreeing to messages, off switches, Meta's daily limit and email (task 11).
