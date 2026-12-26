# WhatsApp assistant, task 4: connecting a phone

**Status: approved and built, 26 Dec 2026** (`supabase/migrations/20261226000005_whatsapp_linking.sql`).
Still open: the test with three owners, which needs the Meta test number.
Plan: [`docs/specs/dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 4 and
"Linking a number".

## Goal

An owner connects WhatsApp in under a minute with no help, and the warden they choose does the same.

## Already built (task 1)

The WhatsApp page under the Account menu; a 6-digit code that lasts 10 minutes; "Open WhatsApp" with
`LINK 482913` already typed; the owner picks one warden; the number is blocked for an hour after 5
wrong codes; a reply on WhatsApp says what happened; disconnecting.

## What gets in the way today

| Today | After task 4 |
|---|---|
| After sending the code you must reload the page | The page changes to **Connected** by itself within a few seconds |
| On a computer, "Open WhatsApp" needs WhatsApp on that computer | A QR code to scan with the phone; it opens WhatsApp with the message typed |
| An old code stays on the screen after 10 minutes and just doesn't work | The page says the code has expired and offers a new one |
| A warden isn't told they were chosen | Their home page shows "Connect your WhatsApp" until they do |
| An owner has to find the page | Their home page shows the same card once WhatsApp is on for the PG |

## Details

- **Checking.** While a code is on screen and the page is in front, it asks every 3 seconds whether
  the phone is connected. It asks at once when the person comes back from WhatsApp. It stops when
  connected, when the code expires, or when the page is closed. The answer contains only yes or no
  and the last 3 digits.
- **Leaving the page.** On a phone, going to WhatsApp and back keeps the code. If the browser reloads
  the page, the person sees Connected if it worked, or makes a new code if not. The code itself is
  never stored readable, so it can't be shown again.
- **QR code.** Shown on wide screens only, made in the app by the code already used for the desk QR.
  Nothing is sent to an outside service.
- **Home page card.** One card, for owners and the chosen warden, only while WhatsApp is on for the
  PG and their phone isn't connected. **Not now** hides it for 7 days on that device. It isn't shown
  again after someone disconnects on purpose.
- **Wording.** Before the code is made, the page says what connecting means: alerts from 9 am to
  8 pm, STOP turns them off, no ID photos or residents' phone numbers. Connecting is the consent, as
  now.
- **Timing.** The audit log entry for a connected phone gains the number of seconds from making the
  code to connecting. No other tracking.

## Database

- `wa_link_status(property)`: this person's own state, for the 3-second check and the home card.
- `wa_inbound` adds the seconds to its audit entry.
- `wa_identities` keeps the time someone disconnected, so the card stays away.

No new tables.

## Tests

- Database: the status is only ever the person's own; an outsider and a warden who wasn't chosen;
  the seconds are recorded; the card's conditions.
- Unit: the check stops when connected, expired or hidden.
- End to end at 390px: the owner connects **without reloading**; the chosen warden sees the card,
  connects, and it goes; an expired code offers a new one. On a wide screen the QR is there.
- With people, once the Meta test number works: three owners who haven't seen the page connect
  without help. Each should take under a minute. This is the plan's "done when", and only a real
  phone can show it.

## Settled while building

- The 10 minutes are counted from the server's clock, so a phone with the wrong time still works.
- When the code expires there is one last check, so a message sent in the final seconds counts.
- Someone whose number was taken over by another person is asked to connect again; that wasn't
  their choice.

## Not in task 4

The menu in the first reply (task 7; until then the reply says you are connected and how to stop
alerts); consent on the residents' joining form, and off switches in Settings (task 11).

## Differs from the plan

The plan says **Settings, WhatsApp**. The page is **Account › WhatsApp**, where the app keeps
settings of this kind.
