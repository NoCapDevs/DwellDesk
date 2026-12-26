# WhatsApp assistant pilot: week 1 (linking and webhook)

The plan is [`docs/product/whatsapp-assistant-pilot.md`](../../product/whatsapp-assistant-pilot.md)
(owner's document, 20 Dec 2026). This spec covers **week 1**: the three tables, Connect
WhatsApp on the web, and the webhook. The assistant itself (AI and tools) comes in weeks 2–5,
each with its own spec.

## Who and where

- Only PGs the team switches on (`property_settings.whatsapp_assistant`, set by the team, no
  grant to the app). That is how the pilot stays at 2 PGs, and it is the kill switch.
- Per PG: one owner number and one warden number. A number belongs to one person in one PG.

## Linking a number (10-minute code)

1. On the web, **WhatsApp** page (owner and warden; link in the Account menu): "Connect
   WhatsApp" → a 6-digit code valid 10 minutes, and a button that opens WhatsApp to the
   DwellDesk number with `LINK 123456` typed in.
2. The person sends it. The webhook matches the code (stored hashed) and links the sending
   number to that person and PG. Reply: "Linked to DwellDesk for <PG>."
3. The page shows "Connected · +91 98••• ••321" with **Unlink**. The owner sees both slots
   and can unlink the warden's number.
- Taken slot: a second warden sees "Another warden's number is linked. Ask the owner."
- A new code replaces an unused one. Linking a number that already belongs to someone else
  fails with a plain reply.
- Linking and unlinking are written to `audit_log`.

## Webhook (`/api/wa/webhook`, in the web app)

- `GET` answers Meta's verification with `WA_VERIFY_TOKEN`.
- `POST` checks `X-Hub-Signature-256` on the raw body with `WA_APP_SECRET`, answers 200 at
  once and handles messages after the response (`after()`).
- Each message is recorded once (`wa_message_id` unique, so Meta's retries are ignored).
- **Access is checked on every message**: the number must be linked, the PG switched on, and
  the person still an active member with access to that PG. Otherwise they are treated as
  unknown.
- Unknown numbers get one fixed reply a day and nothing else; their message text is not
  stored.
- Linked numbers, this week: "Connected. The assistant starts soon; until then use DwellDesk
  on the web." (Answers come in week 3.)

### No service-role key in the web app

The lint rule and setup docs keep the service-role key out of `apps/web`. The webhook calls
three `security definer` functions with the anon key plus **`WA_WEBHOOK_KEY`**, a random secret
also stored in Supabase Vault as `wa_webhook_key`. Each function checks the key first. The key
only unlocks: record an inbound message (and link a code), reserve a reply, and record the
reply's result.

## Free limits (Meta rules from 1 Oct 2026)

Enforced in the database when a reply is reserved, so two webhook calls can't race past them:
- only inside 24 hours of that number's last message (no templates, ever, in the pilot);
- 450 replies a month per PG, 50 a month for all unknown numbers, 950 in all (Meta's free
  allowance is 1,000); months in Asia/Kolkata.
A refused reply is simply not sent; the web app stays the place to look.

## Tables

| Table | Holds | Who can read |
|---|---|---|
| `wa_identities` | person, PG, role, number (once linked), hashed code and its expiry, status `pending / active / unlinked` | the person; the PG's owner |
| `wa_messages` | in and out, number, PG and identity when known, Meta message id, kind, text (not for unknown numbers), reply status | the PG's owner |
| `wa_pending_actions` | for week 5 confirm cards: identity, kind, payload, summary, expiry (15 min), status | the person |

All three: RLS enabled and forced, `revoke all` then `grant select`, writes only through
functions, pgTAP tests.

## Settings (env)

Server only: `WA_APP_SECRET`, `WA_VERIFY_TOKEN`, `WA_WEBHOOK_KEY`, `WA_PHONE_NUMBER_ID`,
`WA_ACCESS_TOKEN`, `WA_GRAPH_VERSION` (default `v25.0`), `WA_BUSINESS_NUMBER` (shown on the
Connect page), `WA_SEND_MODE` (`graph`, or `log` for local and tests; `log` is refused when
`VERCEL_ENV=production`).

## Not in week 1

AI, tools, confirm cards, Hindi/Hinglish, the reply-count screen, Meta account setup (owner,
in parallel; see the plan's "Now" row).

> **26 Dec 2026:** the monthly limits in "Free limits" were removed by
> `docs/specs/2026-12-26-whatsapp-paid-alerts/spec.md`.
