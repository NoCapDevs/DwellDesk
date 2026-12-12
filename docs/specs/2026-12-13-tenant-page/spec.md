# Tenant page and reminders

Roadmap **1.15 Tenant page** (rent part), **1.14 Reminders** and the tenant parts of
**1.12 Payments**. Complaints (1.16) and giving notice (1.17) add sections to this page later.

## Goal

A tenant opens a personal link on a cheap phone, with no app and no login, and sees what they owe,
pays by UPI to the owner's UPI ID, and sends the UPI reference number. The owner reminds
people on WhatsApp with that link in two taps.

## Tenant links

- The link is `https://<site>/t/<token>`. The token is 43 characters, base64url of
  HMAC-SHA256(per-PG key, tenancy id + version): 256 bits.
- The per-PG key lives in `org_secrets` (RLS forced, no grants, no policies). Only
  security-definer functions read it.
- `tenant_links` stores only the SHA-256 of the token, plus the version and the revoke time.
  The owner's app can always rebuild the same link, so old WhatsApp messages keep working.
  *Revoke* bumps the version, which makes every earlier link dead.
- Lookup is `tenant_view(token)`, executable by `anon`: it hashes the token in SQL and returns
  only that tenancy's data. Tenants who have moved out can still see their final dues.

## Tenant page `/t/[token]`

- Header: DwellDesk logo, PG name, building and city.
- "Hi Asha". *Rent due* card: amount, due date, late in plain words. Or *All paid* /
  *Advance ₹X*.
- *Pay by UPI* (bottom bar): `upi://pay?pa=…&pn=…&am=…&tn=…&cu=INR` for the amount due.
  Hidden when nothing is due or the owner has no UPI ID.
- *I've paid*: amount and UPI reference number, which waits for the owner's OK. At most 3
  waiting at once, and the same reference rule as everywhere (domain rule 8).
- Bills (latest 6, with lines) and payments (latest 10, with status: *Waiting for owner's OK*,
  *Received*, *Not received*).
- No staff session, `referrer: no-referrer`, `noindex`.

## Reminders (owner, Rent tab)

- *Remind* on a tenant, or *Remind all* on Who owes, opens a sheet with one
  *Send on WhatsApp* button per tenant: `https://wa.me/91XXXXXXXXXX?text=…`, with the amount,
  the due date and their link. Phase 1 has no API sending, so the owner taps each one.
- Building the reminders writes `reminder.prepared` to the audit log (no outbox until the
  worker exists).
- The tenant sheet also has *Copy tenant link* and *New link (old one stops working)*.

## Done when

- pgTAP: a token shows only its own tenancy; a wrong or revoked token shows nothing; anon
  can't read any table; a tenant's submitted payment waits and counts only after the owner
  confirms; the per-PG key is unreadable.
- 390px: owner sends a reminder; the tenant opens the link, sees dues and submits a reference;
  the owner confirms it.
