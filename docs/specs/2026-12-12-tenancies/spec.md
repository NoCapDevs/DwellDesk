# Spec: Tenants and tenancies (roadmap 1.5)

Status: **Draft — awaiting owner approval** · 2026-12-12

## Goal
Record who stays in which bed, from when, at what rent, so the bed board (1.4) and monthly
invoices (1.11) work. The owner adds tenants straight onto a bed (also the base for 1.6
import; joining links come in 1.7).

## Tables
| Table | Holds | Who reads | Who writes |
|---|---|---|---|
| `tenants` | name, phone (+91), optional email. **No ID numbers** | owner; wardens for tenants with a stay in their buildings | owner, via functions |
| `tenancies` | tenant, building, join date, planned/actual move-out date, status (`pending`, `active`, `cancelled`) | owner; wardens of the building | owner, via functions |
| `bed_assignments` | tenancy on a bed for `from`–`to` (inclusive, `to` open while staying), status (`reserved`, `active`, `cancelled`) | owner; wardens of the building | owner, via functions |
| `tenancy_terms` | monthly rent + add-ons (paise, whole rupees) from a date | **owner only** (wardens never see money) | owner, insert only |

- **No double-booking:** `EXCLUDE USING gist (bed_id WITH =, period WITH &&)` over
  reserved/active assignments. Overlap → "This bed is taken for those dates."
- One tenant per phone per org (rejoining reuses the tenant).
- History is never rewritten: rent changes add a term; moving beds ends one assignment and
  starts another; terms are insert-only.
- A stay has ended when its move-out date is before today (Asia/Kolkata); nothing has to
  run at midnight.

## Owner actions (security-definer functions, audited)
- `add_tenant(bed, name, phone, email?, join_date, monthly_rent, add_ons)` → tenancy.
  Bed must be in the org, not blocked, free from the join date.
- `change_rent(tenancy, effective_from, monthly_rent, add_ons)`; not before the join date
  or an existing term.
- `move_tenant(tenancy, new_bed, from_date)`: current assignment ends the day before.
- `set_move_out(tenancy, date | null)`: planned or actual leaving date (null = cancel
  notice); the open assignment ends on it. Settlement comes in 1.17.

## Out of scope
Joining links and ID images (1.7–1.9), deposits (1.6/1.17), invoices (1.11).

## Done when
pgTAP: org isolation; warden sees tenants/stays of their buildings but no terms; double
booking fails at the DB; moving and rent changes keep history; blocked beds refused.
