# Changes: rent proof, cash, flags and tenant PDF

27 December 2026. This replaces every earlier version of this file. The screens are shown in `dashboard.html`, which has an owner, a warden and a tenant view.

**How rent works now:** the tenant pays at the PG desk, by the PG’s own QR or in cash, exactly as they do today. DwellDesk never handles the money. It records the proof, the owner’s approval and the time of both.

| No. | Change | Who uses it |
| --- | --- | --- |
| 1 | Rent notification with the full bill | Tenant |
| 2 | Tenant sends a payment screenshot for approval | Tenant, owner |
| 3 | Full or part payment in cash | Warden, tenant, owner |
| 4 | Owner checks and approves | Owner |
| 5 | Flag a payment, and the warden replies | Owner, warden |
| 6 | Owner changes the rent or removes a late fee | Owner, tenant |
| 7 | Simpler flow for a PG with no warden | Owner, tenant |
| 8 | Tenant details PDF | Owner |

## Removed: UPI IDs and pay links

**We don’t need these, so remove them.** Tenants scan the PG’s own QR at the desk, so DwellDesk never needs the owner’s UPI ID.

- The UPI ID field in PG setup and in Settings
- The question “Is this a personal or business UPI ID?”
- Pay buttons, `upi://` links, and the Copy UPI ID and Copy amount buttons
- Any payment QR made by DwellDesk
- Payment reference numbers, and reading details from screenshots
- The warden uploading a tenant’s screenshot; the tenant does this
- The warden recording online payments; the warden handles cash only

If any of this is already built, delete the screens and the saved UPI IDs. The desk QR for **enquiries** stays, because it has nothing to do with payments.

## Rules that apply everywhere

- **Only the owner can approve.** Rent counts as collected only after that.
- **Two times are saved for every payment:** when it was sent for approval and when it was approved. DwellDesk records both, and nobody can edit them.
- **The tenant never enters an amount.** There is no payment gateway, so DwellDesk can’t know what was paid online. The tenant pays the way they usually do and sends the screenshot. The owner reads the amount from it.
- **Only cash has an amount,** entered by the person who took it. DwellDesk then works out what is left on the bill.
- **The same cash is counted once,** even though the warden and the tenant both enter it.
- **Approve means the bill is fully paid.** If the screenshot shows less than the bill, the owner flags it. The exception is approving part cash alone, which leaves the rest due.

### Status of a bill

| Status | Meaning |
| --- | --- |
| Not paid | Nothing has been sent |
| Part cash, rest due | The warden recorded part cash, and the tenant must pay the rest |
| Waiting for approval | The owner has something to check |
| Screenshot needed | The owner asked the tenant for another screenshot |
| Flagged | The owner found a problem, or the tenant says the cash entry is wrong |
| Part paid | The owner approved part cash alone, and the rest is due |
| Paid | The full bill is approved |

## 1. Rent notification

The tenant gets one message with the month, rent, late fee or other charges, total and due date. It has no UPI ID, QR or pay link.

> **Your December rent is ready**  
> Rent ₹9,500 + late fee ₹300. Total ₹9,800. Due 5 Dec.  
> Pay at the PG desk, then send your proof here.  
> [Open bill]

If the tenant sent proof on or before the due date, don’t add a late fee because the approval came later.

## 2. Tenant pays online at the desk

1. The tenant scans the PG’s QR at the desk and pays in their own UPI app.
2. In DwellDesk they open the bill and choose **Paid online**.
3. They attach the payment screenshot and tap **Send for approval**.
4. The bill shows **Waiting for approval**, and rent reminders stop.

A screenshot is required for every online payment.

## 3. Cash payments

### Full cash

1. The warden taps **Record cash** and picks the tenant. The bill amount is filled in.
2. The warden chooses **Full amount** and taps **Send to owner**.
3. The tenant chooses **Paid with cash** and taps **Send for approval**. They need no screenshot and enter no amount.
4. The owner sees both entries as one payment.

Either person can enter it first. If the tenant enters it first, the warden sees “Did you get this cash?” and records it as full or part.

### Part cash, rest online

Example: the bill is ₹9,500 and the tenant gives ₹4,000 in cash.

1. The warden chooses **Part of it** and enters ₹4,000. DwellDesk works out the remaining ₹5,500.
2. The entry is saved and goes to the owner. The bill shows **Part cash, rest due**.
3. The tenant gets a message: “Suresh recorded ₹4,000 cash. Please pay the remaining ₹5,500 and send the screenshot.”
4. The tenant pays ₹5,500 through the desk QR, attaches the screenshot and sends it for approval. This also confirms the ₹4,000 cash.
5. The owner gets **one request with both parts**, marked “Rest paid with cash. Please verify both.”
6. The owner approves both together, and the bill becomes **Paid**.

- If the recorded cash is wrong, the tenant taps **This cash amount is wrong**. The owner sees this and flags it to the warden.
- If the rest is never paid, the owner can approve the cash alone. The remaining amount stays due.
- The warden can correct a cash entry until the owner approves it.

## 4. Owner checks and approves

New payments appear on the owner’s Home under **Rent to approve**. Each one shows:

| Item | Example |
| --- | --- |
| Tenant | Karan Deshpande |
| Floor, room and bed | Floor 2, Room 204, Bed B |
| Bill | Rent ₹9,500 + late fee ₹300 = ₹9,800 |
| Paid | ₹4,000 cash recorded by Suresh, and a screenshot for the rest |
| Screenshot should show | ₹5,800 |
| Time sent | 25 Dec 2026, 7:45 pm |

DwellDesk can’t read the screenshot, so it tells the owner what to look for:

| What was sent | What the owner sees |
| --- | --- |
| Screenshot only | The screenshot should show ₹9,800 |
| Two screenshots for one bill | The screenshots together should show ₹9,800 |
| Part cash and a screenshot | Rest paid with cash, please verify. The screenshot should show ₹5,800 |
| Cash entered by the warden and the tenant | Suresh and Karan both say it was paid in cash |
| Cash entered only by the tenant | Karan says they paid cash. Suresh hasn’t recorded it yet |
| Cash entered only by the warden | Karan hasn’t confirmed this cash yet |
| Tenant says the cash entry is wrong | Karan says the ₹4,000 cash entry is wrong |

- The owner matches the screenshot with the payment notification in their bank or UPI app. For cash, they approve once they have it from the warden.
- **Approve** marks the bill **Paid** for that tenant, saves the approval time and makes the receipt.
- **If the screenshot shows less than the bill,** the owner taps **Flag** instead (change 5).
- If the tenant says the cash entry is wrong, **Approve** stays off until the payment is flagged and the warden has replied.

## 5. Flags

1. The owner taps **Flag**, picks a reason and can add a note. Reasons: amount is less than the bill, can’t find this payment, screenshot is wrong or unclear, cash amount is wrong, or other.
2. The flag goes to the warden with the tenant’s room, the bill and the owner’s note.
3. The warden speaks to the tenant, then writes what happened in a text box.
4. The warden marks the matter **Closed** or **Not yet**. If they took the missing amount in cash, they enter it here.
5. The warden taps **Send to owner**. The payment returns to **Rent to approve** with the reply.
6. The owner then chooses one:

| Choice | Result |
| --- | --- |
| **Approve** | The bill is marked paid and the flag is closed |
| **Flag again** | It goes back to the warden with a new note |
| **Ask for another screenshot** | The tenant is told why and sends one more, for example after paying the missing amount. Earlier screenshots and recorded cash are kept |
| **Change rent or late fee** | The bill is corrected first (change 6) |

- The owner can approve or remove the flag at any time, without waiting for the reply.
- Flags, notes and replies are kept in the payment’s history.
- While a payment is flagged, the tenant sees “The owner is checking” and the reason. They don’t see the notes between the owner and the warden.

## 6. Owner changes the rent or removes a late fee

This is for when a tenant has agreed something with the owner. The owner opens the tenant’s profile and taps **Change rent or late fee**.

- **Rent:** enter the new amount, then choose **Only December** or **December onwards**.
- **Late fee:** choose **Keep** or **Remove**.
- The new total is shown before saving.
- **Save** updates the bill at once and sends the tenant a new message: “Your bill was updated. New total ₹9,000.”

Rules:

- Only the owner can do this.
- The bill can’t go below an amount that is already approved.
- If this month is already paid, a new rent starts from next month.
- If a payment is waiting, it stays, and the owner checks it against the new total.
- The old amount, new amount and time are kept in the history.

## 7. PG with no warden

One person does everything, so there are fewer steps.

- **Online:** the tenant sends the screenshot, and the owner approves it.
- **Cash:** the owner opens the tenant, taps **I received cash** and chooses full or part. It is approved at once, because the owner already has the money. For part cash, the tenant is asked to pay the rest and send a screenshot.
- **Tenant says they paid cash:** the owner sees “Approve only if you have this cash”.
- **Flag:** it stays with the owner. After speaking to the tenant, the owner taps **Unflag and approve**, **Remove flag** or **Ask for another screenshot**.

## Messages

Each message follows a real event and opens the right page.

| Sent to | When |
| --- | --- |
| Tenant | Rent is ready |
| Tenant | The bill was changed |
| Tenant | Cash was recorded: confirm it, or pay the rest |
| Tenant | Payment approved, or part cash approved with the rest due |
| Tenant | Owner asks for another screenshot |
| Owner | A payment is ready to check |
| Owner | Tenant says a cash entry is wrong |
| Owner | Warden replied to a flag |
| Warden | Owner flagged a payment |
| Warden | Tenant says they paid cash that isn’t recorded |

## 8. Tenant details PDF

The owner can download one PDF with a tenant’s onboarding details and uploaded documents.

- **Page 1:** PG name and address; tenant’s name, phone, email, home town, and college or company; family contact; room, bed, rent, deposit and move-in date; date and time the house rules were accepted.
- **Next pages:** each uploaded document, labelled with its type, such as “Aadhaar” or “College ID”.

**Layout**

- A4 portrait, 20 mm margins, body text at least 11 pt.
- Documents keep their original proportions. Fit them inside the page; never stretch or crop them.
- Correct the rotation of phone photos first. Don’t enlarge a small photo beyond the point where it blurs.
- Two landscape cards can share a page. A full-page document gets its own page. An uploaded PDF keeps all its pages.

**Where it appears:** a **Download PDF** button on the tenant’s page, and in the notification sent when a tenant completes onboarding:

> **New tenant: Aditi Deshmukh**  
> Room 101-B, Skyline PG. Moving in 1 Jan.  
> Rent ₹10,500. Deposit ₹21,000. Phone 98xxx xxxxx.  
> [View details and PDF] [Approve] [Flag]

- **The PDF opens from a secure link, not as a WhatsApp attachment.** It contains ID photos, and an attachment can be forwarded to anyone. Only the owner can open it, after signing in. Every view and download is logged. Create it when requested and don’t keep a stored copy.
- **The owner approves every new tenant,** even when the rent is standard. The tenant can move in while approval is waiting. If the rent is different, bills use the standard rent until the owner approves.

## Build order

1. Remove the UPI parts.
2. Bill, statuses and rent notification (change 1).
3. Tenant proof and owner approval (changes 2 and 4).
4. Cash, full and part (change 3).
5. Flags (change 5).
6. Change rent or late fee (change 6).
7. PG with no warden (change 7).
8. Tenant PDF (change 8).

## Done when

**Payments**

- [ ] No screen, setting or message asks for or shows a UPI ID
- [ ] Every paid bill shows the time it was sent and the time it was approved
- [ ] A ₹9,500 bill with ₹4,000 cash and a ₹5,500 screenshot reaches the owner as one request
- [ ] Full cash entered by both the warden and the tenant is counted once
- [ ] The tenant is never asked to type an amount
- [ ] Approving ₹4,000 part cash alone leaves the rest due
- [ ] A flagged short payment can be fixed with extra cash or a second screenshot
- [ ] Collected, waiting and not paid always add up to the total billed
- [ ] Two taps on Approve record the payment once

**Flags and changes**

- [ ] A flagged payment reaches the warden, and the written reply reaches the owner
- [ ] A cash entry the tenant says is wrong can’t be approved before the warden has replied
- [ ] Removing a late fee changes the total at once and sends the tenant one message
- [ ] In a PG with no warden, the owner can flag, unflag and approve alone

**Access**

- [ ] A warden can’t approve, change rent or see the PG’s total collection
- [ ] A tenant can’t see another tenant’s bill or the notes on a flag
- [ ] A warden, or someone who isn’t signed in, can’t open the tenant PDF
