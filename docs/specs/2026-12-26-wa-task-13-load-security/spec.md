# WhatsApp assistant, task 13: load and security tests

**Status: built 26 Dec 2026, after the owner said to start. Run in full on our own computer; the staging run waits
for the WhatsApp keys there.**
Plan: [`dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 13.
All decisions for tasks 8 to 14: [review page](../2026-12-26-wa-tasks-8-to-14-review.md).

## Goal

Know that it holds up with 500 PGs, before real ones depend on it.
**Done when** 95% of replies arrive within 5 seconds, and no data crosses PGs.

## Decision to approve

**14. The load test runs on staging, against a stand-in for Meta.** Sending thousands of messages to made-up
numbers through the real Meta would cost money and could get our number blocked. The stand-in answers like
Meta, including slow replies and errors. So "within 5 seconds" is measured up to handing the reply to Meta.
The last step to the phone is Meta's, and is checked by hand with the test number.

This adds 500 sample PGs and about 20,000 sample residents to staging, named "Load test 001" and so on. They
stay there, switched off, because our rule is never to delete money records. Before adding them I'll check
the size limit of your Supabase plan, and ask you if it doesn't fit.

## Load test

| | |
|---|---|
| Sample | 500 PGs, 40 residents each, one owner and one warden each, bills, payments and complaints |
| Steady | 5 messages a second for 10 minutes, about 15 times the plan's average day |
| Burst | 50 messages in one second, then 200 people within a minute |
| Mix | Mostly answers, some actions, some messages that aren't understood |
| Automatic | A rent day: thousands of messages queued while people ask questions |
| Trouble | Meta slow, Meta failing, and a new version released mid-test |

It passes when 95% of replies are handed over within 5 seconds, none is lost or sent twice, and every figure
belongs to the right PG. If it doesn't pass, I fix the cause and run it again. The results are written down
either way.

The plan asks for a worker restart. We have no separate worker, so a release mid-test plays that part, and a
killed process does on our own computer.

## Limits against misuse

- **20 messages a minute for each person.** After that, one reply says "Please wait a minute". Messages past
  the limit are saved but not answered.
- **A founder gets an email**, at most once an hour for each kind, when:
  - 5 or more messages fail within 15 minutes;
  - a message waits more than 2 minutes for its reply;
  - a PG goes over 200 typed messages in a day, or over 5 automatic messages for each resident.
- The numbers are settings, so the trial can correct them.

## Security tests

All eight "tests that must pass" in the plan become automatic tests:

1. A warden asks for total collection and is refused.
2. Someone in PG A asks for a resident of PG B and gets no hint that they exist.
3. A removed warden taps an old button and nothing happens.
4. Approving on the web and WhatsApp in the same second records one payment.
5. Two Rahuls in one PG always give a choice.
6. A resident who types "rent due" gets only their page link.
7. Meta is unreachable for 10 minutes; every message arrives later, once.
8. A wrong signature is rejected and not saved.

As well as these: every kind of button is tried with another PG's id, for each role; every WhatsApp function
is tried without its key and by a signed-in user; and codes, names and numbers are searched for in the logs.

Where each of the eight is tested:

| | Test |
|---|---|
| 1 | `whatsapp_security.test.sql` "no totals for a warden"; `whatsapp.spec.ts`; `answers.test.ts` "a total is never offered to a warden" |
| 2 | `whatsapp_security.test.sql` "an owner learns nothing about another PG from any button", and the same for a warden, a resident and a stranger |
| 3 | `whatsapp.spec.ts` "an old button does nothing for a warden who was removed" |
| 4 | `whatsapp.spec.ts` "approved on the web and on WhatsApp at the same moment" |
| 5 | `whatsapp.spec.ts` "two Rahuls"; `answers.test.ts` "two people: a button for each" |
| 6 | `understand.test.ts` "a resident who types gets only the link to their page" |
| 7 | `whatsapp_queue.test.sql` (tries after 1, 5 and 30 minutes, one reply); `send.test.ts` "an outage is tried again"; the load test, part `outage` |
| 8 | `whatsapp.spec.ts`: refused with 401, and no row saved; `signature.test.ts` |

**CI gap closed:** the automatic checks on GitHub skip the web app's unit tests today. They will run.

## Results

The full run on our own computer, 26 Dec 2026, with the final code. **It passed.** Times are from the message
reaching us to the reply being handed to Meta.

| Part | Messages | Answered | 95% within | Slowest |
|---|---|---|---|---|
| Steady: 5 a second for 10 minutes, and the buttons people tapped | 4,587 | all | 0.1 s | 71 s |
| Burst: 50 in a second, then 200 people in a minute | 377 | all | 0.8 s | 64 s |
| Rent day: people write while 12,098 automatic messages wait | 1,073 | all | 0.8 s | 64 s |
| The app killed and started again on that day | 552 | all | 4.8 s | 62 s |
| Meta slow: 2 to 5 seconds for each message | 95 | all | 0.1 s | 1.2 s |
| Meta answers only with errors for 10 seconds | 31 | all | 75 s | 75 s |
| Meta can't be reached for 10 seconds | 66 | all | 66 s | 67 s |
| Meta can't be reached for 10 minutes; run on its own, with the waits between tries skipped | 49 | all, on the fourth try | | |

While Meta itself is down, nobody can be answered within 5 seconds. Those replies went out about a minute later.

- **Sent twice:** none. **About another PG:** none of the 3,999 replies with a name or an amount, and none of
  the 12,687 automatic messages.
- **The slowest replies** are those the stand-in refused at first (1 in 200, made up): tried again after a minute.
  That person's next message waits too, so that they are answered in order.
- **Automatic messages:** 12,098 queued in 38 seconds and all sent within 16 minutes, about 800 a minute, approvals
  first. An approval raised in the middle of it went out within 65 seconds.
- **Meta's calls to us:** all 55,441 accepted, 95% within 0.1 s. Those made while the app was down were sent
  again, as Meta does.
- The founders' email about failed messages was set off by the made-up failures, as it should be.

To run it again: the top of `apps/web/scripts/load/run.mjs` says how.

## What the test found

Each of these was fixed and the test run again:

| Found | Now |
|---|---|
| What each bill still owes was worked out for every PG each time anyone opened a rent page, on the web too | Only the PG or resident asked for is read: 67 ms became 2 ms for a signed-in owner, with the same figures for all 26,834 bills and 20,003 stays, part-paid, cancelled and paid ahead included |
| On a rent day with 12,000 messages, the whole queue was checked again for every ten sent, and sending stopped | The next 300 are checked and 40 go at a time |
| Queuing them was one job. Supabase stops a job after two minutes and undoes it, so on a slower server they might never have been queued | Each run ends after a minute, and the next goes on |
| Everyone who wrote also set off automatic messages, and replies had to wait for a database connection | Only the scheduler's call sends them |
| Delivery reports from Meta were saved after we said "OK", so one could be lost. A lost "failed" report is a missed alert | Saved first. If the database is busy, Meta sends the report again |
| A resident changing rooms next week was already named with the new room, on WhatsApp | The old room until the day they move |

## Settled while building

- **Automatic messages can be about a minute late**, because the scheduler that sends them runs once a minute.
  This was already so for anything done on the web. Before, those caused by a WhatsApp message went within seconds.
- Messages over the 20 a minute are saved but never answered. STOP still counts, without a reply.
- For the founders' email about automatic messages, a PG with fewer than 10 residents counts as 10. Each PG over
  a daily limit is reported once a day.
- The web app sends the founders' emails, so it can't report that it is down itself.
- If the app stops while handling someone's message, that person's next ones wait 2 to 3 minutes, so that they
  are still handled in order.

## Not in task 13

Testing on real phones, which needs Meta's test number (task 14).
