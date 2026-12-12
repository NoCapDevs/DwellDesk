# Receipts

Roadmap **1.13**. The roadmap asks for a PDF made by `apps/worker`; until a worker host is
chosen, a receipt is a printable page (the phone's Print → Save as PDF makes the PDF). Same
interim pattern as "Create bills" (decisions log).

## When a receipt exists

- Every **confirmed** cash or UPI payment gets one receipt, whichever way it was confirmed
  (owner recorded it, owner confirmed a warden's or tenant's entry). A database trigger
  issues it, so no path can forget.
- Not for `deposit` payments (money taken from the deposit at move-out is not money received).
- Numbers run per building: **R-0001, R-0002, …**, never reused, no gaps from failed saves
  (issued in the same transaction as the confirmation).
- `receipts` is insert-only (financial): no update or delete for anyone. If the owner later
  marks the payment "not received", the receipt shows **Cancelled** (read from the payment).
- Existing confirmed payments get receipts when this ships, in the order they were confirmed.

## What it shows

- PG (organisation) name; building name and address.
- Receipt number and date issued.
- "Received from {tenant} ({room · bed})"; amount in figures and in words (Indian system:
  "Rupees Eight Thousand Five Hundred only"); paid on; cash or UPI with the reference.
- Who confirmed it is not shown; no phone numbers, no ID data.

## Where

- Tenant page: each received payment has **Receipt R-0007 →**, opening
  `/t/<token>/receipt/<paymentId>`. Only payments of that tenancy; link rules as the tenant
  page (no-store, noindex, no referrer).
- Owner: Rent → tenant → Payments: **Receipt** link, `/owner/rent/receipt/<paymentId>`.
- Wardens: no receipts (they show money and they don't need them).
- **Print or save as PDF** button; print styles hide the button and the app chrome.

## Data access

- `receipt_view(payment_id, token)` (security definer): with a token, only that tenancy's
  payment; without, owner only. Returns everything the page needs.
- `receipts` RLS forced; staff `select` for owners only.
