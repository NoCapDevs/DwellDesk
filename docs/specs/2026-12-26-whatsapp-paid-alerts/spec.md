# WhatsApp as a normal paid API: no caps, templates, staff alerts

Owner decision, 26 Dec 2026: run the WhatsApp API normally instead of staying inside Meta's
free allowance. Builds on `2026-12-20-whatsapp-assistant`; covers the staff half of roadmap 1.15.

## What changes

- **No monthly caps.** The 450 per PG, 50 unknown and 950 total limits go.
- **Templates are allowed**, so DwellDesk can message first, outside the 24-hour window.
- **Delivery statuses** (sent, delivered, read, failed) are recorded from the webhook.

## What stays, because it isn't about the free tier

- Free-form replies only within 24 hours of the person's last message (Meta's rule).
- One fixed reply a day to an unknown number, so strangers can't run up the bill.
- Linked numbers only, access checked again before every send, per-PG switch, no ID photos or
  phone numbers, and no money amounts to wardens.

## Alerts (utility templates, English)

| Template | When | To |
|---|---|---|
| `dd_payment_waiting` | a payment waits for the owner's OK (not one inside a handover) | owner |
| `dd_cash_handover` | a warden hands over cash | owner |
| `dd_rate_waiting` | a resident joins at a different rent | owner |
| `dd_notice_waiting` | a resident asks to leave | owner |
| `dd_complaint_new` | a resident's or the owner's complaint | warden; the owner if no warden is linked |

Each has one button that opens DwellDesk. Confirming inside the chat is the assistant plan's
week 5. The person who caused an event isn't alerted about it.

## Outbox

Database triggers queue a row in `wa_messages` (`kind = 'alert'`) in the same transaction as the
event. A trigger failure never blocks the event. The web app sends after its response
(`after()`): claim (`for update skip locked`), send, record. Temporary failures are tried up to 3
times. Alerts unsent after 24 hours expire. The worker takes over sending when it has a host.

`STOP` from a linked number turns its alerts off and `START` turns them on; questions still work.

## Not here

- Residents: they need their own WhatsApp opt-in first (rent due, receipts).
- Timed alerts (overdue rent, complaints over 48 hours): they need a scheduler.
