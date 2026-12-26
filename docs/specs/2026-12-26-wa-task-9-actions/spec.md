# WhatsApp assistant, task 9: record cash, approvals, complaint fixed

**Status: built 26 Dec 2026, after the owner said to start.**
Plan: [`dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 9.
All decisions for tasks 8 to 14: [review page](../2026-12-26-wa-tasks-8-to-14-review.md).

## Goal

The three actions work on WhatsApp and join the menu.
**Done when** the record matches one made on the web.

## Decisions

**2. Everyone who joins through a joining link waits for the owner's approval, on the web too.** Today only
a different rent does. The plan says to follow it here.

- They can still move in, and bills run from day one. A standard rent is billed as agreed. A different rent
  is billed at the standard until the owner approves, as today.
- **Flag** leaves them unapproved, and tells the owner to speak to the warden. A flagged person can be
  approved later. Today a flag is final, which would leave them unapproved for good.
- Residents the owner adds by hand, and the existing-residents list the owner locks, count as approved.
- People who joined before this change stay as they are.

**3. A cash handover is one item with one Approve.** A warden can hand over up to 40 entries at once on the
web. The owner approves the handover as a whole, as on the web. To send back only some entries, the reply
links to that handover on the web.

**4. "Fixed" from WhatsApp saves the note "Marked fixed on WhatsApp".** The web insists on a note saying
what was done. Asking for one on WhatsApp would lose the one-tap answer.

## Record cash

- `cash 6000 rahul`, `6k cash 204`. From the menu, or if something is missing: "Type it like
  `cash 6000 rahul`".
- Two people fit, or the name is one letter off: a button for each, then Confirm.
- The Confirm message warns if it looks like a repeat: "₹6,000 cash from Rahul was already recorded today".
- Whole rupees, up to ₹1,00,000. More than that is done on the web.
- The date is the day it was typed, in India. For another day, use the web.
- **Warden:** "Saved. It now waits for the owner's approval." **Owner:** approved at once, as on the web.

## Approvals (owner only)

- The menu item, or typing `approve`, lists what is waiting at this PG: payments, handovers and new
  residents, oldest first, up to 9 with "More" after that. Nothing is approved by typing.
- Notices to leave are decided on the web. If any wait, the reply says how many, with a link.
- Tapping one shows its details:

| Item | Shows | Buttons |
|---|---|---|
| Warden's entry | Who recorded it, amount, cash or UPI, resident, room, date | Approve, Send back |
| Resident's UPI payment | Name, room, amount, UPI reference, date | Approve, Send back |
| Handover | Warden, number of entries, total, up to 10 names with amounts | Approve (the web link is in the text) |
| New resident | Name, room, rent, standard rent, deposit, moving-in date | Approve, Flag |

- A flagged person's old button still offers Approve. The list has only what is waiting.
- **Send back** asks why: **Money not received**, **Amount is wrong** or **Wrong tenant**. Tapping a reason
  does it. The reason is saved as on the web.
- **Already handled:** "Approved by Meera on the web, 26 Dec, 10:42 am". Nothing changes.
- ID photos never go over WhatsApp. A new resident's details link to the web.

## Complaint fixed

- `204 fixed`, `204 theek`: "Mark *geyser not working*, room 204, as fixed?" with Confirm and Cancel.
- Several open complaints fit: choose one first. Only one: Confirm at once. None open: it says so.
- Owner and warden can both do it. The resident can still reopen it for 3 days.

## On the web

- Payments, approvals and complaint updates done here show "via WhatsApp", with the person and time.
- **New residents** lists everyone waiting, with their rent, standard rent and a link to their details. The
  owner's Home and the Today answer count them. Text that says a standard rent needs no approval is
  corrected.
- `mission.md` and `roadmap.md` are updated for decision 2.

## How it works

- Cash uses `record_payment`, approvals `decide_payment`, `confirm_cash_handover` and `decide_rate`,
  complaints `update_complaint`: the web's own functions, run with the sender's access.
- Joining now always adds a row to the existing `rate_decisions` table. Approving a standard rent changes
  no bill.
- `complaint_updates` gets a `channel` column. For payments and new residents the web reads the channel
  from the audit log.
- The three items join the menu. An owner with several PGs then has exactly WhatsApp's maximum of 10 lines.

## Tests

- **Same record both ways:** each action is done once on the web and once on WhatsApp, and every saved
  field is compared, apart from ids, times and the channel.
- **Approved on the web and WhatsApp in the same second:** one payment is confirmed, one receipt is made,
  and the other person is told who did it. Tested with two connections.
- A warden can't approve, from the menu, by typing or with a made-up button.
- Nobody can act on another PG's payment, resident or complaint, or learn that it exists.
- Joining at a standard rent waits for the owner and is billed correctly; flag, then approve later.
- Two Rahuls always give a choice before Confirm.
- **End to end at phone width:** warden records cash, owner approves on WhatsApp, receipt on the web.

## Not in task 9

Automatic messages about these events (task 10). Until then the existing alerts keep working; the one about
a rent is still sent only when the rent differs from the standard.
