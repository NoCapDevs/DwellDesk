# WhatsApp assistant, task 3: the sender

**Status: waiting for the owner's approval. No code written.**
Plan: [`docs/specs/dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 3,
plus "Rules for sending" from the automatic messages section.

## Goal

Automatic messages go out at a decent hour, the most important first, never twice, and never about
something that is already dealt with.

## Already built (tasks 1 and 2)

Every message is saved before it is sent; four tries (at once, then 1, 5 and 30 minutes); delivery
recorded as sent, delivered, read or failed; one event queues one message per person; access and
STOP are checked again just before sending. A restart loses nothing.

## 1. Sending hours

- Automatic messages go out from 9:00 am up to 8:00 pm India time, every day. Anything raised
  outside those hours, or due for a retry then, waits until 9:00 am.
- Replies to someone who writes to DwellDesk are never held.
- The scheduler doesn't wake the web app for held messages.
- The hours are kept in one database function, the same for every PG.

This changes how today's alerts behave: a cash entry at 9 pm reaches the owner at 9 am. It shows
on the web at once, as now.

## 2. Order

| Order | Messages today | Added in task 10 |
|---|---|---|
| 1, approvals | payment to check, cash handover, rent to approve | new tenant |
| 2, updates | new complaint, notice | sent back, approved, fixed, late complaint |
| 3, rent | none | rent due |

Within one group, oldest first. This matters most at 9 am, and later when Meta's daily limit is
near (task 11).

## 3. Never twice

Today, if the app stops while sending an alert, the alert is tried again after 5 minutes even if
Meta already has it. Instead:

- An alert is marked `sending` just before the call to Meta. If the app stops before that mark, it
  is safe to try again. If it stops after, the alert is not sent again.
- Every message carries our own id to Meta (`biz_opaque_callback_data`), which Meta returns with
  its delivery updates. When one arrives for an unclear message, its status is corrected to sent,
  delivered, read or failed. This works for replies too. Meta documents that the value comes back
  when it was set, but not for which updates, so it is confirmed with the test number before we
  rely on it. Without it, unclear messages simply stay marked unclear.
- An unclear message that Meta later reports as failed is not sent again automatically.

The cost: in rare cases an alert is missed on WhatsApp. It is still on the web, and the founder
page (task 12) will list it.

## 4. Nothing stale (new, not in the plan)

Holding messages overnight means some are out of date by morning. Just before sending, an alert is
dropped if it has been dealt with:

| Alert | Dropped when |
|---|---|
| Payment to check | confirmed or rejected |
| Cash handover | none of its payments is still waiting |
| Rent to approve | decided |
| Notice | accepted, withdrawn or changed to another date |
| New complaint | no longer open |

It is recorded as `skipped`, not as a failure.

## Database

- `wa_messages` gains `priority` (1 to 3) and `about_id` (the payment, handover or other record).
  `send_status` gains `sending` and `skipped`.
- `wa_claim_alerts` applies the hours, the order and the stale check. `wa_tick` applies the hours.
  New: `wa_alert_sending(key, id)`. `wa_status` also accepts our own id.
- The 24-hour expiry stays. The longest overnight hold is 13 hours, so it is not affected.

## Tests

- Database: just before and at 9:00 am and 8:00 pm; replies at night; order; a stop before and
  after the `sending` mark; each stale case; a delivery update for an unclear message; an update
  with an unknown id is ignored. The time is passed in, so results don't depend on when tests run.
- Unit: our id is on templates and replies; an alert that can't be marked `sending` isn't sent.
- End to end: unchanged flows still pass at any hour.

## Not in task 3

The ten new templates and the events behind them (task 10); email when all tries fail, the daily
limit and the 20 messages a minute limit (task 11); the founder page (task 12).

## Differs from the plan

- The sender runs in the web app, woken by Supabase's scheduler, not in `apps/worker` (task 2
  decision).
- Sending hours and order are listed with the automatic messages (task 10); they are built here
  because they belong to the sender.
