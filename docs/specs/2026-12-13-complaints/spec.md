# Complaints

Roadmap **1.16**. Tenant raises (category, note, photo); warden updates (open → in progress →
fixed); tenant can reopen within 3 days; owner sees ones open over 48 hours.

## Scope now

- Category + note. **Photo comes with the upload pipeline of 1.8** (same one-time upload URL,
  type and size checks, re-encoding to strip location data). Until then the note says what is
  wrong.
- Staff (warden or owner) can also log a complaint for a tenant, for people who come to the
  desk.

## Data

- `complaints`: property, tenancy (who raised it, or for whom), category (`electrical`,
  `plumbing`, `cleaning`, `furniture`, `wifi`, `food`, `other`), note (≤ 500), status
  (`open`, `in_progress`, `fixed`), raised by role, created/updated/fixed times, times reopened.
- `complaint_updates`: history (status, optional note, who as which role, when). Insert-only.
- RLS: owner sees all; a warden sees their buildings. No direct writes; functions only.

## Functions

| Function | Who | Rules |
|---|---|---|
| `tenant_raise_complaint(token, category, note)` | tenant link | At most 5 not fixed at once |
| `tenant_reopen_complaint(token, complaint, note)` | tenant link | Only their own, only fixed ones, within 3 days of fixing |
| `staff_raise_complaint(tenancy, category, note)` | owner, warden of that building | |
| `update_complaint(complaint, status, note)` | owner, warden of that building | Any status to another; a note is required to mark *fixed* |

Every change adds a `complaint_updates` row. Not audited (no personal data or money), so the
audit log stays for sensitive actions.

## Screens

- **Tenant page:** *Raise a complaint* (category buttons and note) and *Your complaints* (status
  in words; *Still not fixed?* reopen within 3 days).
- **Warden › Complaints** (new tab): open and in-progress first, oldest first; tap to
  *Start work* / *Mark fixed* (with what was done); *Log a complaint* for a tenant. Everything that isn't fixed is
  listed, then the 100 that were fixed last.
- **Owner › Complaints** (from Home): the same list. Home shows *N complaints open over 2 days*.

## Done when

- pgTAP: tenant raises and sees only their own; reopen rules; warden scope; another PG sees
  nothing; history rows written.
- 390px: tenant raises → warden fixes → tenant sees *Fixed*.
