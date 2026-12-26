# WhatsApp assistant, task 1: tables, access rules and tests

**Status: approved and built, 26 Dec 2026** (`supabase/migrations/20261226000002_whatsapp_tables.sql`).
Plan: [`docs/specs/dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md) (26 Dec 2026).
It replaces the 2-PG pilot plan of 20 Dec.

## Goal

The database allows one owner and one chosen warden per PG, and one linked phone per person however
many PGs they have.

## Starting point

Week 1 code already exists (`20261220000006`, `20261226000001`; on staging, not on prod). Those
files stay as they are; this is one new migration that reshapes them. No staging PG is switched on.

| | Built now | After task 1 |
|---|---|---|
| Linked phone | one row per person **per PG** | one per person; `active_property_id` remembers the PG |
| Who may ask | first warden to link takes the slot | `wa_pg_access`, key `(property_id, role)`; **the owner picks the warden** |
| Codes | hashed, inside `wa_identities` | own table `wa_link_codes` |
| Messages | `wa_messages` | same, plus `matched_as`; text removed after 90 days |
| Confirm cards | `wa_pending_actions`, tied to a phone link | tied to the person and PG; `done_at` |
| App users can read | owners read messages, people their own links | only owners, and only `wa_pg_access` for their PGs |
| Audit | no channel | `audit_log.channel`: `web` (default) or `whatsapp` |
| Repeat events | not blocked | unique `dedupe_key` on messages going out |

## Rules enforced by the database

- A second owner or second warden row for a PG is refused.
- `wa_pg_access` holds only a person whose active membership has that role for that PG.
- Choosing another warden replaces the old one in the same transaction. Removing a warden, or
  taking the PG away from them, removes their row.
- One phone, one person. Money in `details` is paise.
- RLS on and forced on all five tables, `revoke all`, explicit grants.

## Functions

The existing functions read the old columns, so they change in the same migration and the app
keeps working: linking, unlinking, inbound, replies, alerts. New: `set_wa_warden(property, user)`.
The per-PG switch (`property_settings.whatsapp_assistant`) stays as that PG's off switch.

## Names that differ from the plan

`users` is `auth.users`; `phone` stays `wa_id` and `status` stays `send_status`, as in the current
code. The repo has no outbox table, so outgoing rows in `wa_messages` stay the outbox.

`auto_messages_on` stays `alerts_on`.

## Settled while building

- An owner who connects is covered for every PG they own, including ones added later.
- Unlinking is per person: it disconnects the phone from all their PGs. A warden's place stays,
  because it is the owner's choice.
- The owner can't unlink a warden's phone, only stop WhatsApp for them at a PG. That also fails any
  alert still waiting for them.
- `wa_link_codes` also holds the PG the code was made for, so the reply names the right one.
- A number left on someone who no longer has any PG can be linked by whoever holds the phone now.
- Until Change PG exists (task 7), messages count for the PG the person linked from, or another of
  theirs if that one is switched off.
- The 90-day clean-up also clears the names and amounts stored with alerts.

## Existing links

Copied over. If a person linked different phones for different PGs, the newest is kept.

## Tests (pgTAP)

RLS forced; anon and app users closed out of four tables; an owner reads only their own PGs' access
rows; second owner and second warden refused; an outsider, a removed warden and a warden of another
PG refused; changing the warden cuts off the old one; one person with two PGs has one phone; a
phone can't belong to two people; expired and used codes; a repeated `dedupe_key`; audit channel.

## Not in task 1

Queue, worker, settings page changes beyond keeping it working, matcher, answers, templates.

## Where the plan and the code disagree later on

Not needed for task 1. Each is settled in its own task's spec.

| Task | Disagreement |
|---|---|
| 2, 3 | The plan runs a queue and an always-on worker. `apps/worker` is a stub and has no host. |
| 9 | "Same `packages/core` function as the web": here every change is a database function; core only calculates. WhatsApp would call the same database functions. |
| 10 | The owner approves every new tenant. Today a standard rent needs no approval (18 Dec decision). The plan says it wins; that is also a change to the web app. |
| 10 | `proof_approval` has "View proof". Residents send a UPI reference today, not a picture. |
| 10 | Nine messages only: today's notice and cash handover alerts are not among them, and a handover of 20 residents would become 20 `cash_approval` messages. |
| 10 | Monthly rent, late complaints and 9 am–8 pm sending need a scheduler (`pg_cron` is available). |
