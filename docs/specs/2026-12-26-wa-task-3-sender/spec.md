# WhatsApp assistant, task 3: the sender

**Status: approved and built, 26 Dec 2026** (`supabase/migrations/20261226000004_whatsapp_sender.sql`).
Owner's rule: **no alert may be missed.** Where the choice is a missed alert or a repeated one, it
repeats.
Plan: [`docs/specs/dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 3,
plus "Rules for sending" from the automatic messages section.

## Goal

No alert is ever lost. Automatic messages go out at a decent hour, the most important first, almost
never twice, and never about something already dealt with.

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

## 3. No alert is missed

An alert is finished only when Meta says it was **delivered** or read, or when the thing it is about
has been dealt with. Until then DwellDesk keeps working on it. Ways an alert can be lost today:

| How it is lost today | After task 3 |
|---|---|
| Creating the alert fails; the payment is saved and only a log line remains | A check every 5 minutes finds anything waiting that has no alert, and creates it |
| Four tries fail within 36 minutes | After the fourth it is tried every hour, in sending hours, until it is delivered or dealt with |
| It is thrown away after 24 hours | That limit goes |
| No answer from Meta, so it is never sent again | Sent again after 10 minutes, unless Meta's update shows it arrived |
| Meta accepts it, then reports it failed, or never reports delivery | A reported failure is tried again. No delivery after 1 hour, for example a phone that is off: it shows on the web, and Meta keeps trying |
| Trying again can't help (template not approved, number not on WhatsApp) | It shows on the web at once, with the reason, and is tried again once a day (since task 11: emailed at once, or every hour without an email) |

**On the web.** Alerts not confirmed as delivered show at the top of the person's home page: "2
alerts didn't reach your WhatsApp", each linking to the item. Wardens see no amounts there. It goes
away when the alert is delivered or the item is dealt with. This is the safety net that doesn't
depend on Meta. Email becomes a second one in task 11.

**Doubles.** Every message carries our own id to Meta (`biz_opaque_callback_data`), which Meta
returns with its delivery updates. That settles most unclear sends without repeating them. If no
update comes, the alert is repeated, so in rare cases someone gets the same alert twice. Acting
twice is harmless: a payment can only be confirmed once.

**Replies** to people who write in stay as they are: an unclear one isn't repeated, because the
person can ask again.

**What this can't promise.** Nobody can make a phone receive a message. If it is off or has no
signal, the alert waits on the web and at Meta. A person who sent STOP gets nothing on WhatsApp by
their own choice, and a PG with nobody linked has nobody to message. Both still see everything
waiting on their home page.

## 4. Nothing stale (new, not in the plan)

Holding messages overnight means some are out of date by morning. Just before sending, an alert is
dropped if it has been dealt with. Nothing still waiting for someone is ever dropped:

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
  `send_status` gains `unclear` and `skipped`.
- `wa_claim_alerts` applies the hours, the order, the stale check and the longer retries.
  `wa_tick` applies the hours. `wa_status` also accepts our own id.
- `wa_find_missing_alerts()` runs every 5 minutes. It looks only at things raised while the person
  was linked with alerts on, so connecting a phone doesn't send a flood of old items.
- `my_undelivered_alerts(property)` feeds the home page. It returns only the signed-in person's own.

## Tests

- Database: every row of the table above; just before and at 9:00 am and 8:00 pm; replies at night;
  order; each stale case; nothing found twice by the 5-minute check; a delivery update for an
  unclear message; wardens get no amounts. The time is passed in, so results don't depend on when
  tests run.
- Unit: our id is on templates and replies; an unclear alert is reported as unclear.
- End to end: an alert that fails shows on the owner's home page, and goes when the payment is
  confirmed.

## Settled while building

- STOP, an unlinked warden's phone and a paused PG **hold** alerts instead of dropping them. They go
  out later if the thing still waits. An owner who unlinks ends theirs, because they give up their
  place; they see everything on the web.
- If someone changes phone, waiting alerts go to the new one.
- A complaint that goes back to open is alerted again.
- If the app stops while sending, the alert is sent again after 5 minutes.
- An alert that was never even tried shows on the web after 14 hours, longer than a night, in case
  the scheduler itself isn't working.
- No amounts are shown on the home page card for anyone; the linked page has them for owners.

## Not in task 3

The ten new templates and the events behind them (task 10); email when all tries fail, the daily
limit and the 20 messages a minute limit (task 11); the founder page (task 12).

## Differs from the plan

- The sender runs in the web app, woken by Supabase's scheduler, not in `apps/worker` (task 2
  decision).
- Sending hours and order are listed with the automatic messages (task 10); they are built here
  because they belong to the sender.
- The plan stops after the 30-minute retry and sends an email. Here WhatsApp keeps trying and the web
  shows it; the email is still added in task 11.
