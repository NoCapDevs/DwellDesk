# Small repairs: Rent, complaints and old ID photos

**Status: built and tested, 27 December 2026.** Asked for by the owner ("Repair all three").
Found during the [long lists](../2026-12-27-long-lists/spec.md#not-included-found-on-the-way). The fourth turned up while
repairing the third.

## What went wrong, and what people see now

| | Before | Now |
|---|---|---|
| **1. Rent:** someone has booked but not moved in yet | "Moved out" | "Room 101 · A, joining 6 Jan" |
| **2. Complaints:** more than 100 newer ones came after an open one | It drops off the list. Home still counts it | Every complaint that isn't fixed is listed |
| **3. Old ID photos:** more than 500 are due at once | The files are deleted, but the list stays and the button gives "Too many at once" | One press deletes them all and empties the list |
| **4. Old ID photos:** the photo of someone you turned down in the residents' week | It is listed, but the button gives "Some files could not be deleted". **The photo stays for good** | It is deleted like the others |

The fourth is the serious one. The Privacy page lists such a photo as "Booking cancelled" and says that those are deleted
straight away.

## Rules

**1. Where someone lives** is the bed they are in today. Else it is the bed they booked, with the day they join. Only
someone with neither has "Moved out". The warden's Rent due and WhatsApp already name the room of who has booked.
The Complaints page made the same mistake: it called someone who has booked "Former resident". It uses the same words now.

**2. Complaints:** all that aren't fixed, however old. Below them, the 100 that were fixed last. When there can be more,
the heading says "Fixed (last 100)" instead of "Fixed (100)". The order stays: open first, oldest first.

"Fixed last", not "newest", so that an old complaint marked fixed by mistake is still there to reopen.

**3. Old ID photos** are deleted and noted in groups. Each group is finished before the next begins, so after a lost
connection the owner presses again and the rest goes too. One photo that can't be deleted doesn't hold up the others.
Home and the button give the right number above 1,000 too.

**4. Which photos are due is written once in the database.** The list on the page knew about people who were turned down.
The rule that lets the owner delete a file didn't: it looked for the person's stay, and they never had one. Now both read
the same definition, so they can't differ again. What is due doesn't change.

It is also much quicker. The rule used to go through the PG's whole list for every single file. Deleting 600 photos took
8 seconds on our computer, and now takes 0.7.

## Not repaired

When two people have booked the same bed, one after the other, the warden's Rent due still says "Moved out" for the second
one. The owner's Rent says "Joining 10 Feb". The amounts are right. The list comes from `rent_owed` in the database, which
WhatsApp reads too, so it needs a database change of its own.

## How (for developers)

- `placesOf(board)` in `lib/bed-board-model.ts`: name and place by stay, for Rent and Complaints.
- `loadStaffComplaints`: two queries, `everyRow` for what isn't fixed and the last 100 by `fixed_at`.
- `deleteDueIds`: `begin_id_deletion` again until none are left, because the API gives 1,000 at a time.
- Migration `20261227000002_id_photos_due.sql`: view `id_documents_due` (closed to app users), read by `id_deletion_due`
  and `id_delete_allowed`. Both keep their name, answer and rights, so the old website works on the new database.
  Only repair 4 needs it. Production then gets 20 files.

## Tests

- **Unit:** the place of someone who is in a bed, has booked one, or is changing rooms.
- **Database:** the file of someone turned down can be deleted by the owner and nobody else, and never while they still
  wait. For every photo, the rule and the list say the same.
- **Browser, 390px:** each of the four, failing on the code before. Someone who joins in a week; an open complaint behind
  120 newer ones; 1,060 old ID photos; a real photo of someone turned down. Who really left still shows "Moved out".
