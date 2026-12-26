# WhatsApp assistant, task 5: understanding messages

**Status: approved and built, 26 Dec 2026** (`packages/assistant`,
`supabase/migrations/20261226000006_whatsapp_matching.sql`).
**Not finished:** the 100 real messages haven't arrived, so the 90-of-100 target isn't shown yet.
Plan: [`docs/specs/dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 5 and
"Matching a message".

## Goal

Work out which of the nine menu items a message means, with fixed rules and no AI.
**Done when** at least 90 of 100 real messages match correctly and **none match wrongly**.

Not understanding costs one extra tap on the menu. Understanding wrongly shows or records the wrong
thing. So when in doubt, the answer is "not understood".

## What people will notice

Nothing yet. Replies stay as they are until the answers exist (task 6). Until then DwellDesk only
records what it understood, which shows us real wording early.

## Rules

Checked in this order; the first match wins.

1. **Button or menu tap.** Runs what the button says.
2. **STOP and START**, as today.
3. **Action.** `cash 6000 rahul`, `204 fixed`.
4. **Word list.** `baaki`, `khaali`, `kisne nahi diya`.
5. **Name or room** in the PG they are using now.
6. **Nothing.** Not understood.

### Every word must be explained

A message matches only if every word in it is a listed word, a name, a room, an amount, or a small
filler word (please, sir, show, list, bhejo, hai). One unexplained word means not understood.

| Message | Result |
|---|---|
| `sir rent due list bhejo` | Rent due |
| `rahul will pay today` | Not understood. Without this rule it would show Today |
| `204 not fixed`, `204 theek nahi hua` | Not understood. It never marks a complaint fixed |
| `yes`, `haan`, `ok` | Not understood, and nothing is saved |

### When two things fit, ask

| Message | Buttons to show |
|---|---|
| `cash` | Cash with warden, Record cash |
| `rahul rent due` | Rent due, Rahul · 204 |
| `rahul`, with two Rahuls | Rahul · 204, Rahul · 311 |

### Spelling

- Capitals, punctuation, extra spaces and emoji don't matter.
- One wrong, missing, extra or swapped letter is allowed in words of 5 letters or more. An exact match
  always beats a near one. If a near match fits two things, both are offered.
- Amounts and room numbers are never corrected.
- The list has English, Hindi in English letters, and Hindi in Devanagari. Marathi words are added
  if the real messages have them.

### Cash

- `6000`, `6,000`, `₹6000`, `rs 6000` and `6k` are the same amount. `1.5k` is 1,500. Amounts are whole
  rupees, kept as paise, with the same limits as the web form.
- The words can come in any order: `rahul cash 6k`, `cash rahul 204 6000`.
- **A number that is a room in this PG is never taken as an amount by guessing.** `cash 500 204` is
  clear if only 204 is a room. If both numbers are rooms, or the only number is a room
  (`cash 204 rahul`), the amount is asked for.
- `cash 6000` with no name is understood as Record cash with the person missing.
- Matching never saves anything. Recording needs the Confirm button (tasks 8 and 9).

### Names and rooms

- Residents living in, joining, or on notice at the current PG. Not people who have left.
- First name, last name or both. A room as written on the web: `204`, `room 204`, `A-101`.
- A name in another PG gets exactly the same result as a name that doesn't exist, even if the sender
  owns both PGs. Change PG comes in task 7.

### Owner or warden

The match says whether the item is allowed for this person, from the plan's table. A warden who types
`approve` matches Approvals, marked **not allowed**. The database still checks access itself; the
matcher is never what protects data.

## Where it lives

- `packages/assistant`, as the plan says: a new folder in this project, not an outside library. Pure
  code like `packages/core`: no database, framework or network.
- `packages/assistant/src/words.ts` holds every word. Adding a word changes only that file.
- The worker (`apps/web/lib/wa`) runs it after a message is claimed.

## Database

- `wa_people(key, message)`: names and rooms for the sender's current PG, and the chosen warden's
  name. Access is checked again. It returns no phone numbers, amounts or IDs. It is asked only when
  the message needs names.
- `wa_inbound_done` also saves `matched_as`: the menu item, `choice` when two things fit, or empty when
  not understood. Names and amounts are never put there.

No new tables. Message text is already kept for linked people only and removed after 90 days.

## The 100 real messages

**Needed from the founders:** real messages, typed the way owners and wardens type them, spelling
mistakes included. For each: the message, whether an owner or a warden wrote it, and what they
wanted. Replace residents' names with other common names, and leave out phone numbers.

- 60 are used to build the word list. **40 are set aside** and only used at the end, so the result shows
  how it does on wording it hasn't seen.
- All 100 become a permanent test: 90 right and 0 wrong, or the build fails.
- Both results are reported: all 100, and the 40 alone.

Without them I can build everything and test it on examples I write, but the task stays open. Good
results on my own examples would not show that the target is met.

## Tests

- Unit: every row of every table above; every listed word; near spellings; every amount format;
  rooms against amounts; owner and warden.
- Random messages (`fast-check`, already used in `packages/core`): never crashes, never changes an
  amount or room number, and never matches when a word is unexplained.
- Database: the wrong key; a removed warden; a person in another PG; residents who left; no phone
  numbers in the result.
- End to end: a linked owner's `baaki` is saved as Rent due, and the reply is unchanged.

## Settled while building

- **A corrected name is never acted on.** `cash 6000 deepak` with only Deepa living there first
  matched Deepa. Those are two different names, so a name that is one letter off is offered as a
  button ("did you mean") and nothing happens until it is tapped. Corrected menu words run directly.
- The first letter must be right for any correction: `rohit` never becomes Mohit.
- A question isn't a report: `204 fixed?` and `204 theek karo` ("please fix it") are not understood.
- `theek hai` means "OK", so it never marks anything fixed. `theek` needs a room or "complaint".
- `karan ko 6000 cash diya` and `give 6000 cash karan` mean money going out, so they are not
  understood as cash received.
- ❌ and 👎 are the exception to "emoji don't matter": they make a message not understood.
- Amounts with paise, dates, sums and minus signs are not understood.
- If fetching the names fails, only the record of what was understood is lost; the reply still goes.

## Not in task 5

The answers and their wording (task 6); the menu, sending buttons and Change PG (task 7); confirming
and recording (tasks 8 and 9); the founders' page of messages not understood (task 12).

## Differs from the plan

- **Every word must be explained** is stricter than the plan, which doesn't say what to do with extra
  words. It's there because the target is zero wrong matches.
- **A menu word plus a name** offers both. Going strictly by the plan's order would show the whole
  Rent due list for `rahul rent due`.
