# WhatsApp tasks 8 to 14: what to approve

**Status: the owner said to start, one task at a time (26 Dec 2026). Tasks 8 to 13 are built, and task 14
(release) is prepared.**

Each task has its own spec. This page has every decision in one place. The first four matter most.
To change one, give its number.

## Look at these first

| No. | Decision | If you'd rather not |
|---|---|---|
| 2 | Everyone who joins through a link waits for the owner's approval, on the web too. They can still move in | Keep today's rule: only a different rent needs approval. This goes against the plan |
| 6 | The WhatsApp message about a resident giving notice stops, because it isn't one of the nine | Keep it as a tenth message |
| 8 | A resident's button opens their page without signing in, as shared links do today | Ask them to sign in each time |
| 9 | Rent messages go only for bills the owner has made by tapping "Create bills" | Add automatic bills first |

## The rest

| No. | Task | Decision |
|---|---|---|
| 1 | 8 | Typed actions need Confirm; Approve, Send back and Mark fixed work in one tap. A mistaken approval is undone on the web. That button was missing until 26 Dec, and is now there |
| 3 | 9 | A cash handover gets one message and one Approve |
| 4 | 9 | "Fixed" saves the note "Marked fixed on WhatsApp" |
| 5 | 10 | A resident's proof is their UPI reference number, not a picture |
| 7 | 10 | Payment messages give the amount, not the month |
| 10 | 11 | Residents agree with a separate box that isn't ticked for them; existing residents turn it on themselves |
| 11 | 11 | After four failed tries, one email; without an email address, hourly WhatsApp tries continue |
| 12 | 11 | One new library (`nodemailer`) and a second mailbox; emails hold no names or amounts |
| 13 | 12 | Founders are a list set by hand, and can read messages that weren't understood; this is recorded |
| 14 | 13 | The load test runs on staging with a stand-in for Meta; its sample PGs stay there, switched off |
| 15 | 14 | Finished tasks go to staging without asking again; production is always asked |
| 16 | 14 | Each release step waits for the one before it to go well |

## The specs

- [Task 8: Confirm step](2026-12-26-wa-task-8-confirm/spec.md)
- [Task 9: record cash, approvals, complaint fixed](2026-12-26-wa-task-9-actions/spec.md)
- [Task 10: the nine automatic messages](2026-12-26-wa-task-10-messages/spec.md), with the ten texts for Meta
- [Task 11: consent, off switches, daily limit, email](2026-12-26-wa-task-11-consent-limits/spec.md)
- [Task 12: founder page](2026-12-26-wa-task-12-founder-page/spec.md)
- [Task 13: load and security tests](2026-12-26-wa-task-13-load-security/spec.md)
- [Task 14: release](2026-12-26-wa-task-14-release/spec.md), with the list of what only you can do

## After approval

I build tasks 8 to 13 in order, each with its tests, and prepare task 14. I stop and ask only if the code
and these specs disagree, or something needs your keys or accounts.
