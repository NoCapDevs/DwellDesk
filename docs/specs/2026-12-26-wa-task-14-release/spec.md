# WhatsApp assistant, task 14: release

**Status: prepared (26 Dec 2026). The steps themselves wait for what only you can do.**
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

95% of messages answered within 5 seconds with 500 sample PGs, nothing lost in a restart, failures reach a founder, and
two weeks on trial PGs without a wrong amount. Where each stands:
[release guide](../../setup/whatsapp-release.md#launch-checklist).

## Rehearsal

On our own computer, with production's exact code and database version and made-up data. On 26 Dec with the 18 changes
there were then, and on 27 Dec with all 19, after [long lists](../2026-12-27-long-lists/spec.md) had added one. Both times:

| | Result |
|---|---|
| Update the database | 2 to 3 seconds. Every bill, balance, bed and row count was the same before and after |
| The old site on the new database | All its browser tests pass. So the code can follow later, and can go back on its own |
| The new site without WhatsApp keys | Works. Its WhatsApp addresses refuse everything |

The steps, the way back and the daily checks: [whatsapp-release.md](../../setup/whatsapp-release.md).

## The daily figure check

"No wrong amounts" has to be measured, not hoped for. Every morning at 6, the database works out each live PG's
figures twice: as its owner sees them on the website, with the owner's own access rights, and as WhatsApp would
answer. Then it compares them.

| | Compared |
|---|---|
| Money | Collected this month, owed in total, overdue, cash with wardens, and what each resident owes and since when |
| Beds | All, filled, empty, someone leaving |
| To do | Late residents, payments to check, new residents to approve, notices, open complaints, complaints older than 2 days |

- Both are worked out at the same moment, so a payment made in between can't look like a mistake.
- **If something differs,** founders get an email naming the PG, and `/founders` shows which figure. Neither shows
  amounts: founders never see a PG's money (task 12). The two values stay in the database, for whoever repairs it.
- `/founders` also shows since which day nothing has differed. That is the last line of the launch checklist.
- PGs without WhatsApp are checked too, so a founder knows a PG's figures agree before switching it on.
- To check at once: `select public.wa_check_figures();` in the SQL editor.
- A warden's figures aren't compared separately. What each resident owes comes from the same calculation.
- It takes at most 90 seconds, and checks PGs on WhatsApp first. With 502 sample PGs it needed 38 seconds. If some don't
  fit, the page says how many were checked.
- It compares figures in the database, not the page a person sees. The browser tests compare those. For money, the pages
  read the very same function since 27 Dec ([long lists](../2026-12-27-long-lists/spec.md)).

**Tests:** a PG with part-paid, cancelled and overdue bills gives no difference; a fault put in on purpose, on
either side, is found and named; app users can't read or run any of it; the website's own pages show the figures
that the check calls "the website's"; and 500 PGs fit in the time Supabase allows a job.

## Undoing a wrong payment on the website

Decision 1 (task 8) says a mistaken approval can be sent back on the web. The database allows it, but the
website only offered it while a payment was waiting. Once confirmed, a wrong amount couldn't be corrected
anywhere, and owners will mistype some.

- **Rent › the resident › Payments** gets **Undo** on each confirmed cash or UPI payment. It asks why.
- The payment stays on record as "Not received", with the reason. It no longer counts as paid, and its receipt says
  Cancelled. To correct an amount: undo it, then record the right one.
- Whoever sent it in is told on WhatsApp, as when it is sent back before approval: the warden for their entry, the
  resident for their UPI payment. No new kind of message.
- Owners only, and only on the web. Money taken from the deposit at move-out can't be undone, because the settlement
  counts on it. A small migration adds that check.

**Tests:** undoing makes the rent due again, cancels the receipt and tells the warden; WhatsApp then says who sent it
back; deposit money is refused; the button isn't there for waiting, undone or deposit payments.

## What I prepare

- The production steps in order, database before code, with how to check each and how to go back.
- A daily check for the trial that compares each PG's WhatsApp figures with the web's, and reports any
  difference.
- A one-page guide for owners and wardens, and one for the founder who sits beside them.
- The setup guide, corrected from start to finish.

## Found while preparing

- **The website's long lists stop at 1,000 rows.** For a sample PG with 1,220 bills the Rent page showed too little
  overdue; WhatsApp and the database were right. A PG of 100 beds gets there in about 10 months. **Repaired on 27 Dec:**
  [long lists](../2026-12-27-long-lists/spec.md). Late fees could also be charged twice, and Rent stopped opening for a PG
  with several hundred past residents. Both are repaired too.
- **Meta publishes an app only with the address of a public privacy page.** DwellDesk has none yet.

## What only you can do

Meta's app, number and keys, a second mailbox, the lawyer, 100 real messages, and the trial PGs. The list to tick off is
in [manual-checklist.md](../../setup/manual-checklist.md), sections H and K.
