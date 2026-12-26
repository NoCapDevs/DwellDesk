# WhatsApp assistant, task 14: release

**Status: waiting for the owner's approval. No code written.**
Plan: [`dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 14.
All decisions for tasks 8 to 14: [review page](../2026-12-26-wa-tasks-8-to-14-review.md).

## Goal

Real PGs use it, one step at a time, with a way back at every step.
**Done when** the launch checklist in the plan is ticked.

I can prepare everything, but not finish this task alone. It needs Meta's approval, real owners and two
weeks of use.

## Decisions to approve

**15. Each finished task goes to staging without asking again.** This covers the staging database and code
for tasks 8 to 13, once all checks pass. It includes the load test's sample data. **Production is never
included.** I ask each time.

**16. A step starts only when the one before it has gone well**, even if that is later than the plan's date.

## Steps

| Step | Plan's date | Starts when | What is switched on |
|---|---|---|---|
| 1. Staging | Before 9 Feb | Meta's test number works | Everything, for sample PGs |
| 2. Trial PGs, answers | 9 Feb | Three owners link in under a minute; the 100 real messages pass | Answers |
| 3. Trial PGs, actions | 16 Feb | A week of answers with no wrong figure | Actions, with a founder beside each owner the first time |
| 4. Trial PGs, automatic messages | 23 Feb | Templates approved; privacy line read by the lawyer | Automatic messages |
| 5. All PGs | 2 Mar | The checklist below is ticked | Everything, PG by PG |

**Going back:** switch that part off for the PG on the founder page. It works on the next message. The web
keeps working. No figures are lost, because both use the same records.

## Launch checklist

- [ ] 95% of messages answered within 5 seconds with 500 sample PGs (task 13)
- [ ] A restart in the middle loses nothing (task 13)
- [ ] Failed sends and slow replies reach a founder (task 13)
- [ ] Trial PGs have used it for 2 weeks with no wrong amounts

## What I prepare

- The production steps in order, database before code, with how to check each and how to go back.
- A daily check for the trial that compares each PG's WhatsApp figures with the web's, and reports any
  difference.
- A one-page guide for owners and wardens, and one for the founder who sits beside them.
- The setup guide, corrected from start to finish.

## What only you can do

- [ ] Meta app, the DwellDesk number, INR billing (before 1 Jan 2027) and business verification
- [ ] Decide the final web address, then submit the ten templates
- [ ] Put the keys in Vercel and Supabase
- [ ] A second mailbox for alert emails
- [ ] 100 real messages from owners and wardens, without phone numbers and with names changed
- [ ] Three owners to try linking, and a look on Android and iPhone
- [ ] Lawyer reads the privacy line
- [ ] Choose the trial PGs
