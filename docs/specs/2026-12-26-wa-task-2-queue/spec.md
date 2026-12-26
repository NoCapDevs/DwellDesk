# WhatsApp assistant, task 2: receive once, queue, never lose a message

**Status: approved and built, 26 Dec 2026** (`supabase/migrations/20261226000003_whatsapp_queue.sql`).
Plan: [`docs/specs/dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 2.
Owner decision, 26 Dec 2026: Supabase's scheduler instead of an always-on server.

## Goal

Every message Meta delivers is saved once, answered once, and still answered if something fails
partway. No new server.

## The problem today

The webhook tells Meta "OK" first and saves the message afterwards. If the database is unreachable
or the function stops in between, the message is lost, because Meta won't send it again. If sending
a reply fails, nothing tries again. Alerts that fail for more than a few seconds wait until someone
else's action happens to send them.

## How it will work

1. **Receive.** Check Meta's signature, then save every message in the delivery in one database
   call, marked `waiting`. Only then answer "OK". If saving fails, answer with an error so Meta
   sends it again. A repeat is recognised by Meta's message id and ignored.
2. **Work at once.** After answering Meta, the same function claims waiting messages and replies.
   This is the normal path, so nobody waits for the scheduler.
3. **Scheduler.** Every minute `pg_cron` checks for messages or alerts that are due. Only if there
   are any, `pg_net` calls `/api/wa/work` in the web app, which does the same work as step 2.

| Rule | How |
|---|---|
| One person's messages in order | a message can't be claimed while an older one from that phone is waiting or being worked on |
| Different people side by side | claims skip rows another worker holds |
| A worker that dies | its claim is free again after 2 minutes |
| Retries | after about 1, 5 and 30 minutes, then `failed` and kept for the founder page (task 12) |
| One reply per message | a reply carries a key made from the message, so a retry can't create a second one |
| Unsure whether a reply was sent | not sent again: a missing reply is better than a wrong double one |
| Too late | nothing is sent once Meta's 24-hour window has closed |

## Queue: the message table, not `pgmq` (differs from the plan)

The plan names `pgmq`. The version Supabase gives us (1.5.1) can't keep one person's messages in
order, which the plan requires, so we would build the ordering ourselves anyway. `wa_messages`
already works as the queue for alerts. Using it for incoming messages too means one place to look,
and saving and queueing can't disagree. An always-on worker could later claim from it unchanged.

## Database

- `wa_messages` incoming rows gain `work_status` (`waiting`, `working`, `done`, `failed`) and
  `outcome` (what `wa_inbound` decided). The existing `attempts` and `next_try_at` are used.
- `wa_receive(key, messages)` saves a whole delivery; `wa_claim_inbound(key, limit)`;
  `wa_inbound_done(key, id, ok, error)`. All check the webhook key, like the existing functions.
- Linking codes are still checked at the moment of receiving, so a 10-minute code can't expire in
  the queue. Text from unknown numbers is still never stored.
- `wa_tick()` runs every minute; `wa_purge_old_text()` (task 1) runs daily at 3:30 am India time.
  Neither can be called by app users.
- Old scheduler and call history is cleared daily.

## The `/api/wa/work` address

It accepts only a request with its own key (`WA_WORK_KEY`). The call carries no personal data and
the address returns none. The key can only wake the worker, not read or send anything chosen by the
caller. The address and key live in Supabase Vault; where they are not set, the scheduler does
nothing, so production is unaffected until it is set up.

No service-role key goes into the web app.

## Set up by hand, per environment

`WA_WORK_KEY` in Vercel; `wa_work_url` and `wa_work_key` in Vault (on staging the address includes
Vercel's bypass code). Added to `docs/setup/whatsapp.md`.

## Tests

- Database: the same message twice, alone and inside one delivery; order for one phone; two workers
  at once; a dead worker; retry times; giving up; app users refused; the tick does nothing when idle
  or not set up.
- Unit: a save failure answers Meta with an error; a wrong work key is refused; one message failing
  doesn't stop the others.
- End to end: the same message sent twice is saved once and answered once; a message left waiting is
  answered through `/api/wa/work`.

## Settled while building

- "Couldn't reach Meta" is retried; "sent, but no answer came back" is not. To tell them apart the
  app waits 12 seconds for a send instead of 5.
- Alerts now follow the same four tries (at once, then 1, 5 and 30 minutes) instead of three within
  a few seconds.
- `wa_inbound_done` also takes the attempt number and whether to retry, so a worker that lost its
  claim can't overwrite the one that took over.
- While one message from a person waits for a retry, their later ones wait too. That keeps the order.
- Someone removed while their message waited is treated as unknown.
- `wa_inbound` can no longer be called by the app, so nothing is saved without being queued.

## Limits of this choice

- Retries and later timed messages can run up to about a minute late. Normal replies don't wait.
- Each call works for a limited time and leaves the rest for the next one. Task 13's test with 500
  PGs decides whether that is enough; if not, we add a server.

## Not in task 2

The full sender with email fallback (tasks 3 and 11), understanding messages (task 5), the 20
messages a minute limit (task 11), the founder page (task 12), bills, PDFs and ID deletion.
