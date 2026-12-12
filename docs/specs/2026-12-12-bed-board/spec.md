# Spec: Bed board (roadmap 1.4)

Status: **Draft — awaiting owner approval** · 2026-12-12

## Goal
Owner and warden see every bed's status at a glance and act on it.

## Status (derived, never stored)
View `bed_status` (security invoker), for today in Asia/Kolkata:

| Status | Shown as | Rule |
|---|---|---|
| `blocked` | Blocked | bed is blocked |
| `on_notice` | Leaving 5 Jan | today's stay has a move-out date |
| `occupied` | Occupied | a stay covers today |
| `reserved` | Joining 5 Jan | no stay today, one starts later |
| `vacant` | Empty | none of the above |

Plus tenant name, join date and leaving date. No money in the view.

## Owner `/owner/beds`
- Counts on top: Empty · Leaving · Occupied.
- Filters: All, Empty, Leaving, New (joined in the last 30 days).
- Floors → rooms → beds; each bed shows label, status pill and tenant name.
- Tap an empty bed → **Add tenant** sheet (name, mobile, join date, monthly rent, food
  add-on optional).
- Tap a taken bed → tenant sheet: phone, joined, rent; **Change rent**, **Move to another
  bed**, **Set leaving date**.
- "Rent due" filter arrives with invoices (1.11).

## Warden `/warden/beds`
Same list and filters, read-only, **no rent**. Adding tenants comes with joining links (1.7).

## Done when
pgTAP: status correct for every combination (blocked, empty, joining later, staying,
leaving, left, moved, cancelled); browser at 390px: add a tenant, see Occupied, set leaving
date, see Leaving.
