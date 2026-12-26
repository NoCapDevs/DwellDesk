# WhatsApp assistant, task 6: the six answers

**Status: approved 26 Dec 2026, with wardens seeing rent owed on the web too. Built 26 Dec 2026.**
Plan: [`docs/specs/dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 6.

## Goal

A linked owner or warden asks, and WhatsApp replies with the answer.
**Done when** every figure equals the same figure on the web.

## Three decisions

**1. Wardens see how much rent each resident owes, but no total.** Decided by the owner on 26 Dec 2026, and
the same as the plan ("Yes, no total"). It is new for wardens, and applies on WhatsApp **and on the web**:

- Today: "6 residents owe rent", which opens a new **Rent due** page: each resident, room, amount owed and
  how late, largest first.
- Rooms: a "Rent due" filter, and the amount owed when they tap a resident's bed.

It is the amount owed now, not the monthly rent or past payments. A warden can still add up a short list
themselves.

**2. A warden's own cash is a list, not a sum.** The plan gives wardens "own cash only"; the product's
rule is that wardens never see money totals, and their Cash page on the web follows it. So they get
their own entries that still wait for the owner, with each amount and no sum.

**3. The owner's Rent page gains "Cash with warden".** The web has no such figure today, so there is
nothing for WhatsApp to equal. It is the cash a warden has recorded that the owner hasn't confirmed
or rejected yet, for each warden, with handovers included.

## The answers

Every reply starts with the PG's name. The figures below are examples.

**Today** (`hi`, `today`)

```
*Sunrise PG* · Today
Beds: 38 of 42 filled
Collected this month: ₹3,12,000
Late: 4 residents, ₹38,500

Needs you:
• 3 payments to check
• 1 notice to confirm
• 2 complaints open over 2 days
```

A warden's has the beds, open complaints, people joining and leaving this week, and how many of their
cash entries are waiting. No amounts.

**Rent due**

```
*Sunrise PG* · Rent due
₹52,000 from 6 residents
1. Rahul · 204 · ₹9,500 · 12 days late
2. Karan · 311 · ₹9,000 · due 5 Jan
…
```

Largest first, as on the web. A warden gets the same list without the line that has the total.

**Empty beds**

```
*Sunrise PG* · 4 empty beds
204: 1 bed
311: 2 beds
A-101: 1 bed (joining link sent)
Leaving soon: 2
```

**Find resident**

```
*Sunrise PG* · Rahul, room 204, bed B
Staying since 1 Aug 2026
Rent due: ₹9,500, 12 days late
Open complaints: 1
```

Owners and wardens both see the rent line. A room shows everyone in it, and says if a bed is empty.

**Complaints**

```
*Sunrise PG* · 3 open complaints
1. 204 · Water / plumbing · 5 days
2. 311 · Wi-Fi · 2 days · being fixed
```

Oldest first. The resident's own words stay on the web, because they can contain anything.

**Cash with warden**

```
*Sunrise PG* · Cash with Suresh
₹18,500 in 3 entries, waiting for your OK
```

## Rules for every answer

- **Little personal data.** First name, room and amounts. If two people in a list share a first name,
  the first letter of the last name is added. Never phone numbers, family contacts or ID photos.
- **Ten lines at most,** then "and 14 more" with a link to that page. Links open the web app, which
  needs sign-in.
- **Nothing to show is an answer:** "No rent is due", "No empty beds".
- **Amounts** are written as on the web (₹9,500), and dates are India dates.
- **Current figures.** Each reply is worked out when it is sent. If the figures can't be read, the
  message is retried; it never replies with a part of an answer or a zero in place of an error.
- English only, for now.

## When it isn't one of the six

| Situation | Reply |
|---|---|
| Two things fit | "Did you mean:" and a line for each: "Rahul V · 204: type `rahul 204`" |
| A name one letter off | The same, with one line: "Deepa · 102: type `deepa 102`" |
| Not understood | "I didn't get that. You can type: today, rent due, empty beds, complaints, cash with warden, or a name or room" |
| Asking for something it doesn't know, such as "total collection" | The same help text, so a warden gets no figure |
| Not allowed for a warden | "Only the owner can do this" |
| Record cash, approvals, complaint fixed | "This is coming to WhatsApp soon. For now, use the web:" and the link. Nothing is saved |

Buttons replace the typed choices in task 7.

## How it works

- `wa_answer(key, message, item, …)` in the database returns the figures for the message's PG. It checks
  again that the sender still has their place there, and uses the same balance and bed views as the web.
  **A warden's result has no totals in it**, only single residents' rent and their own cash entries, so a
  mistake in the wording can't reveal one.
- `rent_owed(property)` is the one calculation behind both. The app can't call it. `staff_rent_owed` lets a
  PG's own staff read it for the web pages; bills and balances stay closed to wardens.
- `packages/assistant/src/answers.ts` turns figures into text. Pure code, all wording in one place.
- The worker matches the message before replying (task 5 did it after) and sends the answer.
- Each PG keeps its own off switch, as now.

No new tables. Replies are kept with the conversation and cleared after 90 days, as now.

## Known differences from the home page

- **Bills not created yet.** If an owner hasn't created this month's bills, Rent due is lower on both
  WhatsApp and the web. The web also says bills are ready to create; WhatsApp doesn't yet.
- Today lists decisions and problems. Setup steps, enquiries and old ID photos stay on the web.

## Tests

- Database: each figure for a PG with late, part-paid, paid ahead, moved-out, joining and leaving
  residents; cash alone and in a handover, waiting, confirmed and rejected; a warden's results contain
  no totals; another PG, a removed warden and a wrong key get nothing.
- Unit: the exact wording of every answer, empty answers, one and many, 10 and 11 lines, two people
  with the same first name.
- **End to end, the "done when":** an owner asks each question, and the figures in the replies are
  compared with those on the web pages at that moment. A warden's rent amounts are compared with the
  owner's Rent page, on WhatsApp and on the web. The plan's test "a warden asks for total
  collection and is refused" is included.

## Not in task 6

The menu, buttons and Change PG (task 7); recording and approving (tasks 8 and 9); the limit of 20
messages a minute, which the plan doesn't place in a task (proposed for task 13, with the load tests).
