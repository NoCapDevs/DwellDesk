# WhatsApp: going live

What to do, in order, from "finished on staging" to "on for every PG", how to check each step, and the way back.
Spec: [task 14](../specs/2026-12-26-wa-task-14-release/spec.md). Keys and Meta: [whatsapp.md](whatsapp.md).

**Two rules**

1. **The database first, then the code.** Today's live site works on the new database. The new site doesn't work on
   the old one.
2. **Production changes only when the owner says so**, once for the database and once for the code.

## Part A. Update production, with WhatsApp off

Nothing is sent and no PG is switched on in this part. It needs no WhatsApp keys.

### What people will notice straight away

| Who | What |
|---|---|
| Owners | Everyone who joins through a link now waits for their approval. The resident can still move in. Someone who was flagged earlier shows again, so they can still be approved |
| Owners | **Rent works in a new way:** residents pay at the desk and send a screenshot, wardens record cash, and the owner approves or flags. Saved UPI IDs are deleted and the pay buttons go. Payments that were already waiting show as **Earlier entries** |
| Owners | **Download PDF** with a resident's details and ID |
| Owners | **Undo** on a payment that was confirmed by mistake. The receipt then says Cancelled |
| Owners | On Rent, a resident's bills and payments show a moment after opening that resident. Someone who has booked shows with their room and the day they join, no longer as "Moved out" |
| Owners | Privacy: the ID photo of someone who was turned down can now be deleted. If there are any, Home asks as before |
| Wardens | A rent desk: record cash, answer what the owner flagged, and see what each resident owes, one by one, without a total. The cash handover form is gone |
| Residents | **No more Pay by UPI.** After paying at the desk they send a screenshot, or confirm the cash the warden recorded |
| Residents | A WhatsApp box on the joining form, not ticked, and a WhatsApp switch on their page. It says their PG doesn't send these yet |
| Owners and wardens | **WhatsApp** under the person button at the top. It says "Not on for (their PG) yet" |

**So the lawyer reads the privacy line before this part.** The box shows from the moment the new code is live.

### Before

- [ ] Staging was checked on a phone: sign in, a joining link, cash, rent, approve.
- [ ] GitHub shows green for the commit that goes live.
- [x] The update was rehearsed with all 23 changes: [see below](#rehearsed-on-27-december-2026). If another change is
      added, rehearse again.
- [ ] Production has a backup from today: Supabase › DwellDesk-prod › Database › Backups. The free plan has
      none, so the organisation is on **Pro** first.
- [ ] It's a quiet hour, such as after 9 pm.
- [ ] Keep the result of this, from production's SQL editor:

```sql
select (select count(*) from public.invoices) as bills,
       (select sum(amount) from public.invoice_lines) as billed,
       (select count(*) from public.payments) as payments,
       (select sum(amount) from public.payments where status = 'confirmed') as paid,
       (select count(*) from public.tenancies) as stays,
       (select count(*) from public.bed_status where status in ('occupied', 'on_notice')) as filled_beds;
```

### The update

1. **List what will change.** It must be exactly 23 files, `20261220000006` to `20261227000005`:

   ```powershell
   pnpm exec supabase db push --dry-run --remote=oldrvrlospsdyuancizz
   ```

2. **Update the database:** the same command without `--dry-run`. In the rehearsal it took 2 seconds.
3. **Check it**, in the SQL editor:
   - the query above gives the same numbers as before;
   - `select public.wa_check_figures();` says `0 different`.
4. **Open the live site**, still with the old code, as an owner: Home, Rent, Rooms. There's no hurry to do step 5. Until
   then the old site asks the owner to approve everyone who joins, worded as if their rent were different.
5. **Update the code:**

   ```powershell
   git push origin main:production
   ```

   Wait until Vercel shows the deployment as **Ready**.
6. **Check the site on a phone.** Owner: Home, Rent, New residents. Warden: Home, Cash, Rent. A resident's page.
7. **Add the founders** ([whatsapp.md](whatsapp.md#adding-a-founder)) and open `/founders`.

### Going back

| What is wrong | Do this |
|---|---|
| The new site | Vercel › the project › **Instant Rollback** to the deployment before. Leave the database alone: the old code works on it. From then on new versions don't go live by themselves, so once it is repaired, choose the new deployment there and **Promote** it |
| A figure in the database | Repair it with a new migration. Don't undo old ones |
| Data is damaged | Restore the backup. Everything entered since is lost, so only as a last resort |

### Rehearsed on 27 December 2026

On our own computer, with production's exact code and database version, all 23 changes and made-up data. One of its PGs
had 202 residents and 1,891 bills.

| | Result |
|---|---|
| The database update | 2 seconds. Every bill, balance, bed and row count was the same before and after |
| Today's live site on the new database | All its browser tests pass, so step 5 can wait and a rollback works |
| The new site without any WhatsApp keys | Works. Messages sent to its WhatsApp addresses are refused |

## Part B. Connect production to WhatsApp

Follow [whatsapp.md](whatsapp.md) for production: Meta, keys, templates. It needs a public privacy page first, because
Meta asks for its address. Every PG is still off. Then, with a PG of your own:

- [ ] Switch on its **Answers** on `/founders`. Connect your phone, and get answers to `hi` and `rent due`.
- [ ] Switch on **Actions**. Record cash with `cash 100 (a name)`, tap Confirm, and find it on the web.
- [ ] Switch on **Automatic messages** before the templates are approved, and record full cash as the warden, and confirm it as the resident. The owner
      gets an email, which shows that the second mailbox works.
- [ ] Do the same once they are approved. The owner's phone gets it, with View payment.

## Part C. One step at a time

A step starts only when the one before went well, even if that is later than the date in the plan.

| Step | Starts when | Switch on | Went well when |
|---|---|---|---|
| 1. Staging | Meta's test number works | Everything, for the sample PGs | Three owners each link in under a minute without help. The 100 real messages are understood, or ask "Which one?" |
| 2. Trial PGs: answers | Step 1 | **Answers** | A week with no difference on `/founders` |
| 3. Trial PGs: actions | Step 2, with a founder beside each owner the first time ([guide](../guides/founder-first-visit.md)) | **Actions** | A week. Every entry made on WhatsApp is right on the web |
| 4. Trial PGs: messages | Step 3. Templates approved, business verified | **Automatic messages** | A week. Nothing sent twice or to the wrong person |
| 5. Every PG | The checklist below is ticked | All three, a few PGs a day | Nothing in "When to switch off" happens |

**Choosing the trial PGs.** Three owners is enough if between them they have a warden, no warden, and two PGs.
Together under 200 residents until Meta raises the limit of 250 people a day.

### Every morning during the trial, 5 minutes on `/founders`

1. **WhatsApp and website figures:** "No difference", and this morning's date.
2. **Failed:** anything new? The reason is in plain words. Try again if it makes sense.
3. **Not understood:** words people really use. Send them to be added.
4. **Oldest waiting:** "Nothing".

### When to switch off

| What happened | Do this first |
|---|---|
| A wrong amount, on WhatsApp or as a difference on `/founders` | That PG's **Answers** and **Automatic messages** off. Actions stop with Answers. Then call the owner |
| A message reached the wrong person | **Switches › The whole assistant** off, for every PG |
| The same message twice, or at the wrong time | **Switches › All automatic messages** off |
| An owner approved or saved a wrong payment | Nothing to switch off. On the web: Rent › the resident › **Undo**, then record the right one |
| Meta or the internet is down | Nothing. Each message is tried again after 1, 5 and 30 minutes. Then alerts go by email, and answers wait under **Failed** for "Try again" |

Switching off works from the next message. The website keeps working and no record is lost: both use the same ones.
To see what differed, in the SQL editor:

```sql
select c.checked_at, p.name, x -> 'figures' as figures
from public.wa_figure_checks c, jsonb_array_elements(c.different) x
join public.properties p on p.id = (x ->> 'property_id')::uuid order by c.checked_at desc;
```

Amounts are in paise. `each:` is one resident's stay. Don't copy the result into a chat or an email.

## Launch checklist

- [x] 95% of messages answered within 5 seconds with 500 sample PGs: 0.8 seconds on our own computer (26 Dec). To
      repeat on staging once its keys are in
- [x] A restart in the middle loses nothing (26 Dec, same test)
- [x] Failed sends and slow replies reach a founder: on `/founders`. **The email needs the second mailbox**
- [ ] Trial PGs have used it for 2 weeks with no wrong amounts

The website's long lists had to be repaired before step 5: they stopped at 1,000 rows, so a PG with more bills than that
saw wrong amounts. **Repaired on 27 December 2026** ([spec](../specs/2026-12-27-long-lists/spec.md)). The website now shows
the same as WhatsApp, however long a PG's history. It goes live with Part A.
