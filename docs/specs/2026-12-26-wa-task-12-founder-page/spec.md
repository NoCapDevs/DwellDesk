# WhatsApp assistant, task 12: the founder page

**Status: waiting for the owner's approval. No code written.**
Plan: [`dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 12.
All decisions for tasks 8 to 14: [review page](../2026-12-26-wa-tasks-8-to-14-review.md).

## Goal

Founders see what failed, what wasn't understood and how much each PG uses.
**Done when** a founder can find a failed message in a minute.

## Decision to approve

**13. Founders are a short list, and what they open is recorded.** DwellDesk has no founder role today.
Founders are added by hand in Supabase, never in the app. The page shows owners' and wardens' own typed
messages when they weren't understood, because that is how words get added. They can hold a resident's
name, so phone numbers are hidden, and each time a founder opens that list it is recorded. The linking page
will tell owners and wardens this.

## The page, `/founders`

Anyone else gets "not found", signed in or not.

| Part | Shows |
|---|---|
| **Top** | Is it working: oldest waiting message, failed today, people messaged today against Meta's limit, emails sent today |
| **Failed** | Time, PG, message type, to owner, warden or resident, the reason in plain words, tries, whether an email went. Filter by PG, day and type. **Try again** |
| **Not understood** | The text, PG, role and time, newest first, 90 days. Similar texts are counted together |
| **PGs** | For each: owner and warden linked, messages in and out in the last 7 and 30 days, failures, its three switches |
| **Switches** | All automatic messages, and the whole assistant. Both ask to confirm |

- Never shown: phone numbers, amounts, residents' names, or the text of messages that were understood.
- **Try again** goes through the same queue, so it can't send something already delivered or dealt with.
- Every switch change and retry is recorded with the founder and time.
- Works on a phone, because that is where a founder will be when something fails.

## How it works

- Two small tables: `founders`, and `founder_log`. Both closed to app users, with forced row-level security
  and tests.
- The page uses functions that check the signed-in person is a founder every time. The service key isn't
  used.
- The normal sign-in by email code is used.

## Tests

- Owners, wardens, residents and signed-out visitors get "not found", and each function refuses them.
- Nothing returned holds a phone number, an amount or a resident's name from our records.
- Failures of each kind appear with a clear reason. Try again sends once.
- **The "done when":** with 500 PGs and 50 failures, find one by PG and day in under a minute at phone width.

## Not in task 12

Emails to founders when something goes wrong (task 13).
