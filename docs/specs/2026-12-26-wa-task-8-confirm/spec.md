# WhatsApp assistant, task 8: the Confirm step

**Status: built 26 Dec 2026, after the owner said to start.**
Plan: [`dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 8.
All decisions for tasks 8 to 14: [review page](../2026-12-26-wa-tasks-8-to-14-review.md).

## Goal

Anything typed that would change a record is shown back first, and saved once when Confirm is tapped.
**Done when** double taps and expired buttons change nothing.

## Decision to approve

**1. Typed actions need Confirm. Buttons that already say what they do don't.** "cash 6000 rahul" and
"204 fixed" can be misread, so they ask first. **Approve**, **Send back** and **Mark fixed** sit under a
message that states the name and amount, so one tap does it, as in the plan. A mistaken approval can be
sent back on the web, as today.

## What people see

> *Skyline PG*
> Record ₹6,000 cash from Rahul, room 204?
> **[Confirm] [Cancel]**

| They do | They get |
|---|---|
| Tap Confirm | "Saved", with what was recorded |
| Tap Confirm again | "Already saved at 10:42 am". Nothing changes |
| Tap Cancel | "Cancelled. Nothing was saved" |
| Tap Confirm after Cancel | "This was cancelled. Nothing was saved" |
| Tap either after 15 minutes | "This button has expired. Nothing was saved. Type it again" |
| Type "yes", "haan" or "ok" | "Tap Confirm to save it. Typing doesn't save anything" |
| Start another action first | Each Confirm belongs to its own message; both work |

## The rules

- **Saved once.** Doing the action and marking it done happen together, with the row locked. Two taps in
  the same second still save one record.
- **A crash can't lose or repeat it.** If the app stops after saving but before replying, the retry sees
  that this same tap did the work, and sends the normal "Saved" reply.
- **Tied to its PG.** It is saved for the PG named in the question, even if they have switched since.
- **Access is checked again at the tap.** A removed warden, a changed phone or a switched-off PG saves
  nothing.
- **Only the person who was asked can confirm it.**
- **If the web's rules refuse it** (the resident has left, for example), the reply gives the same plain
  message as the web, and nothing is saved.

## How it works

- The table `wa_pending_actions` exists since task 1. A migration adds: when it was cancelled, which tap
  did it, and the result. It stays closed to app users.
- `wa_ask_action` saves the details and returns an id. The button carries that id and the PG's id, never a
  name or an amount.
- `wa_run_action` checks the tap, then runs the **same database function as the web** with the sender's
  own access. The web's checks therefore apply without being written twice.
- The plan says actions use `packages/core`. On the web these actions live in the database, so both sides
  use that one function. This is the same intent: one set of rules.
- Everything done this way is marked `whatsapp` in the audit log, with the person and time.
- Finished and expired rows are deleted after 90 days. The audit log keeps the lasting record.
- The step is built with "record cash" as its first action. Typing `cash 6000 rahul` works now. A missing
  name or amount, a choice between two people and the menu item come with task 9.
- A tap counts from when it arrived, so one made in time isn't refused because we were slow.

## Tests

- **Database:** two taps at once from two connections; a tap after 15 minutes, after Cancel, from another
  person, from a removed warden and for a switched-off PG; a made-up id; the retry after a crash; an action
  the web would refuse; the access used for one action doesn't carry into the next.
- **Unit:** every reply above; "yes", "haan" and "ok" with and without something waiting.
- **End to end:** type, confirm twice, and find one record on the web.

## Not in task 8

The three actions themselves (task 9).
