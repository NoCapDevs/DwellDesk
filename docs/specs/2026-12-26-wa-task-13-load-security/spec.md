# WhatsApp assistant, task 13: load and security tests

**Status: waiting for the owner's approval. No code written.**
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

**CI gap closed:** the automatic checks on GitHub skip the web app's unit tests today. They will run.

## Not in task 13

Testing on real phones, which needs Meta's test number (task 14).
