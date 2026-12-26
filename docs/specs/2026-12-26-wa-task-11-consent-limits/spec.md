# WhatsApp assistant, task 11: consent, off switches, daily limit and email

**Status: built 26 Dec 2026, after the owner said to start.** Not yet tried on a real phone or with a real mailbox.
Plan: [`dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 11.
All decisions for tasks 8 to 14: [review page](../2026-12-26-wa-tasks-8-to-14-review.md).

## Goal

Messages go only to people who agreed, stop when they say so, and reach people another way when WhatsApp
can't. **Done when** a person who switched messages off gets none.

## Decisions to approve

**10. Residents agree with a separate box, not ticked for them.** On the joining form: "Send me rent,
payment and complaint messages on WhatsApp". They can join without it. Residents who are already here get
the same choice on their own page, and receive nothing until they turn it on.

**11. Failed messages: tries after 1, 5 and 30 minutes, then one email, then WhatsApp stops for that
message.** This is the plan's rule. You also said no alert may be missed, so if there is no email address or
the email fails, WhatsApp keeps trying every hour until it arrives or is dealt with. It also stays on their
Home page, as now.

**12. Email needs one new library and one mailbox.** The library is `nodemailer`, the usual one for Node. It
works with Gmail now and Amazon's Mumbai service later, by changing settings only. Use a **different mailbox
from the sign-in codes**, because Gmail allows about 500 emails a day and a busy rent day could otherwise
block sign-ins. The emails hold no names or amounts, only "Something needs you at Skyline PG" and a link,
because Gmail handles them outside India.

## Agreeing and stopping

| Who | Agrees | Stops |
|---|---|---|
| Owner, warden | When linking, as now | STOP on WhatsApp, or a switch on their WhatsApp page |
| Resident | The box on the joining form or the existing-residents form, or a switch on their page | STOP on WhatsApp, or the switch |

- We keep when they agreed and which wording they saw.
- Stopping takes effect on the next send, and covers the email copy too. Everything stays on the web.
- Messages already waiting are dropped for a resident who stops. An owner's or warden's wait, and go only if
  they start again and the item still needs them, as now.
- STOP covers every PG for that phone number.
- **Privacy notice:** gains a line saying WhatsApp (Meta) carries the messages they agree to, and that they
  can stop any time. Its version changes, so we know who agreed to which. Your lawyer should read it.

## Switches for the founders

| Switch | Off means |
|---|---|
| One PG: answers | Nobody there can ask; they get "paused" and a web link |
| One PG: actions | Answers work; actions link to the web |
| One PG: automatic messages | No automatic messages for that PG |
| All automatic messages | None for any PG |
| The whole assistant | Everything is paused. Incoming messages are still saved |

The three switches for one PG are what the release steps in the plan need. They are on the founder page
(task 12). Owners can't change them. New PGs start with all three off.

## Meta's daily limit

- Meta counts the different people we message first in any 24 hours: 250 for a new business, then 2,000 and
  up. The limit is a setting, and the sender counts the same way.
- **The last 30 places are kept for approvals.** When only those are left, a rent message waits for the next
  day if it still has one before the due date. Otherwise it goes by email. Warden and resident updates go
  by email at once.
- People we messaged in the last 24 hours, or who wrote to us, take no new place.
- With no email address, it waits for the next free place.
- At most 300 emails a day. Past that, they wait for the next day and show on the founder page.

## How it works

- A migration adds: consent and stop times for residents, the switches, an email state on messages, and a
  count of people messaged. New tables get forced row-level security, explicit grants and tests.
- Email goes through the same queue as WhatsApp, never inside a page request, and is marked before sending
  so it can't go twice. As with WhatsApp, if the connection drops at the wrong moment we can't know whether
  an email left; then it isn't sent again, and shows on the founder page.
- Settings `EMAIL_HOST`, `EMAIL_USER`, `EMAIL_PASSWORD` and `EMAIL_FROM` go in Vercel. Until they are set,
  the hourly WhatsApp tries continue.

## Tests

- Stopped by WhatsApp, by switch, and just before a waiting message goes: nothing is sent, by email either.
- A resident who never agreed gets nothing, whatever happens to their rent or complaints.
- Meta unreachable for 10 minutes: every message arrives later, once.
- Fails four times: one email, and no WhatsApp message later. No email address: hourly tries.
- 250 people, 220 used: an approval goes, a rent message waits or is emailed.
- Each switch on its own, and turned back on.
- The email holds no name, amount or phone number.

## Settled while building

- A failure that can't get better (the number isn't on WhatsApp, a template isn't approved) is emailed at
  once instead of after four tries. Without an email it is tried every hour; task 3 tried it once a day.
- Only a confirmed sign-in address is used. A resident added by the owner who has never signed in has none,
  so WhatsApp keeps trying, because the email's link opens their page.
- If we can't tell whether an email left, it isn't sent again, but WhatsApp keeps trying.
- When all 250 places are used, approvals go by email too.
- Emails go between 9 am and 8 pm, like the messages.
- STOP works from the moment it arrives, also while a PG or the whole assistant is paused.
- With actions off, an owner can still list what waits for approval; tapping Approve gives the web link.
- The box and the switch are shown at every PG. Where messages aren't on yet, the resident's page says so.

## Not in task 11

The founder page that shows the switches (task 12).
