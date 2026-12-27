# Long lists: right figures after 1,000 bills

**Status: approved and built on 27 December 2026. Not on staging or production yet.**
Found while preparing the WhatsApp release: [task 14](../2026-12-26-wa-task-14-release/spec.md#found-while-preparing).
It comes before step 5 there (every PG on WhatsApp).

## Goal

A PG with years of history sees the right figures on the website, and its pages open quickly.

**Done when**, for a PG with more than 1,000 bills, 1,000 payments and 1,000 bill lines:

- Rent and the owner's home show the right amounts, the same as WhatsApp's.
- "Bills ready" offers only bills and late fees that are really due.
- Each download has every row exactly once.

A small PG sees exactly today's figures.

## What went wrong

Three faults, each from reading a long list in one go.

**1. Lists stop at 1,000 rows.** Supabase sends at most 1,000 rows for one request and doesn't say that there are
more. A PG of 100 beds gets there in about 10 months.

**2. Rent and home stop opening.** The website puts the id of every resident the PG ever had into one web
address, and an address that is too long is refused. On our computer that starts at about 207 residents, those who
left included. [Supabase names about 16 KB](https://supabase.com/docs/guides/troubleshooting/fixing-520-errors-in-the-database-rest-api-Ur5-B2)
as the limit for hosted projects, so there it would be roughly 400. That is an estimate: I haven't tried it on staging.

**3. A late fee can be charged twice.** "Create bills" looks up the late fees already charged in a list that also stops at
1,000. For a PG with more of them, it can take one that was charged for a new one. The database refuses a second late
fee for the same bill only on the same day, so on another day the resident is charged again. With a late fee per day this
can come within months: every day the owner presses "Create bills" adds one for each late bill. Tried on the old website,
with a sample PG that had 1,495 late fees: one press charged 10 residents the same ₹200 a second time.

A sample PG with 100 residents, 198 counting those who left, and 1,590 bills:

| | Website before | Right, and now shown |
|---|---|---|
| Late | ₹73,125 | ₹1,23,825 |
| Bills ready | 593 bills, ₹52,70,325 | 3 bills, ₹28,425 |
| Payments waiting for your OK | None | 2 |
| Cash with warden | Not shown | ₹3,000 |
| Bills download | 1,000 rows | 1,590 |
| Payments download | 1,000 rows | 1,565 |

The 590 wrong bills do no harm if the owner presses "Create bills": the database refuses a second bill for the same
month.

## Decisions, approved on 27 December 2026

Apart from the figures being right, only decision 2 changes what people see.

**1. The database works out the figures for Rent and home.** One new function gives everything at once: collected,
still due, late, cash with wardens, each resident's balance, and what is needed to see which bills are missing. It is
one answer, not a list, so nothing can be cut off. Only the PG's owner gets it. A warden gets nothing. Which bills and
late fees are due is still decided by the same rules as now (`packages/core`).

**2. A resident's bills and payments load when you open that resident.** Today they all come with the page: 1 MB for
the sample PG. **You will notice this:** after tapping a resident, "Loading…" shows for a moment. Everything else on
the page looks the same, except that amounts of ₹10 lakh and more now stay inside their card.

**3. Downloads are read to the end.** A small helper asks for the rows after the last one it got, until there are no
more. So a payment saved during the download can't make a row come twice or go missing. The other way, counting rows
from the start (`.range()`), does have that risk, and took 8 seconds instead of 1.3 for 12,000 payments. Bills come in one
answer from a second function, because what is paid on a bill depends on that resident's other bills.

**4. The morning figure check reads what the pages read.** Today it has its own copy of the website's rules. With
decision 1 it can ask the same function, so it compares WhatsApp with what the owner really sees.

**5. The same weakness in other lists is repaired too**, where it can really happen (table below). Each is a few lines.

**6. A rule for new code.** One line each in `techstack.md` and `CLAUDE.md`: a list that can grow is read to the end or
worked out in the database, and never put into an address.

Supabase's limit stays at 1,000. Raising it would only move the fault. No new dependency.

## Every other list on the website

| List | Goes wrong when | You would see | Now |
|---|---|---|---|
| Rooms, owner and warden: phone and rent of who is in a bed | About 207 people are in beds in one PG | The page doesn't open | Asked in groups of 100 |
| Remind all on WhatsApp | About 207 people owe | An error | Asked in groups of 100 |
| Cash handed over: the names | About 207 payments are in waiting handovers | Rent doesn't open | Uses the names already loaded |
| Cash handed over: the payments | The newest 30 handovers hold over 1,000 | Too little cash | Read to the end |
| Amenities on the joining link | 143 rooms with all seven | Some aren't filled in | One row for each room |
| ID photos in the residents' week | Over 1,000 residents of the whole account joined by the link | A photo seems missing | Only this PG's |
| "Approved by … via WhatsApp" | Over 1,000 in the whole account | Older payments lack that line, nothing else | Asked for the payments shown |

207 is for our computer. On a hosted project it is roughly 400.

Tried after the repair with 300 people who all owe, 160 rooms with all seven amenities, and 30 waiting handovers of 40
payments: every phone number, amenity, payment and reminder is there, for the owner and the warden.

These can't pass 1,000 in a real PG, so they stay as they are:

- One row for each bed, open joining link, room, floor, warden, PG, open complaint or notice. A PG would need over
  1,000 beds; our owners have 30 to 200.
- One row for each person who owes now: the warden's Rent due, and the "owes" mark on Rooms.
- One resident's own page, receipts and move-out.
- Old ID photos to delete: see the last section.

These show only the newest on purpose: complaints 100, enquiries 300, handovers 30, a warden's entries 20.

## Speed

Until the server has sent the page, on our computer (middle one of 7 tries):

| PG | Rent before | Home before | Rent after | Home after |
|---|---|---|---|---|
| Small: 7 residents, 20 bills | 0.08 s | 0.10 s | 0.09 s | 0.10 s |
| Sample: 198 residents, 1,590 bills | 0.83 s | 0.85 s | 0.32 s | 0.33 s |
| 1,120 residents, 1,837 bills | Doesn't open | Doesn't open | 0.74 s | 0.72 s |
| 200 beds after 5 years: 12,167 bills | Doesn't open | Doesn't open | 2.1 s | 2.1 s |

- **"Loading…" after tapping a resident** shows for about 0.1 seconds, in each of these PGs. On a phone with a weak
  connection it is longer. If the bills don't load, the screen says so and offers "Try again".
- **The Rent page of the sample PG** went from 996 KB to 71 KB.
- **The morning check** takes a little longer for a small PG: 0.015 seconds instead of 0.008. For 500 PGs that is 3 to
  4 seconds more than the 38 it took, of at most 90. Worked out, not measured again.

## Different from what you approved

Two small things turned up while building:

- **Someone who waits for your approval** was listed on Rent without a name. Now the name shows.
- **Rows of the same day in a download** had no fixed order. Now they are in the order they were added.

## How (for developers)

- Migration `20261227000001_long_lists.sql`: `rent_view(property)` and `rent_bills(property)` return `jsonb`, run with
  the caller's own row security, and are granted to `authenticated` only. `rent_view` also checks `auth_is_owner`,
  because a warden can read their own entries in `payments`. `wa_web_figures` calls it. No table and no existing figure
  changes, so the old website keeps working on the new database. Production then gets 19 files instead of 18, so the
  rehearsal of task 14 is repeated with it.
- `findDueBills` becomes a plain calculation on that answer, so unit tests can cover it without a database.
- `everyRow` reads a table in the order of `id`, always after the last one, until a page is empty. It doesn't rely on the
  limit being 1,000.
- A resident's bills and payments come from a server action, and are asked for again after each save.

## Tests

- **Database (pgTAP):** `rent_view` against figures worked out by hand: part-paid, late, cancelled, advance, deposit
  money, last month, someone who left. The same balances as today's views. Nothing for a warden, another owner or a
  signed-out visitor. The morning check finds no difference, and still finds a fault put in on purpose.
- **Unit:** the helper with a server that cuts at 3 rows, and with rows added while reading. Bills already made and late
  fees already charged are never offered again, on a later day either.
- **Browser, 390px:** a PG with over 1,000 bills, payments, lines, late fees and residents. Rent and home show amounts
  known in advance, equal to `wa_web_figures`; `wa_figure_differences` gives `[]`; "Create bills" charges no late fee
  that was charged on an earlier day; the oldest and newest bills of one resident show, also after a lost connection; all
  three downloads have every row once.
- Every existing test still passes. One WhatsApp test passed only once on the same database, because it looked for words
  that its last run had left there, and it hung after a run that had stopped halfway. Both are repaired in the test.

## Not included, found on the way

- **An old open complaint can drop off the list.** Home counts every open complaint, but the Complaints page shows only
  the newest 100 of all.
- **More than 500 old ID photos can't be cleared.** The files are deleted, but the database refuses to note more than
  500 at once, so the list never empties. A PG gets there only if nobody deletes for years.
- **Someone who is booked but hasn't moved in yet** shows on Rent as "Moved out".
- **The largest PG's 2 seconds** can come down by almost half, by adding up each bill once in the database.

I can repair these separately.
