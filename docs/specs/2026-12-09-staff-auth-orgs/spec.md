# Spec: Staff auth and orgs — database baseline (roadmap 1.1, part 1)

Status: **Draft — awaiting owner approval** · 2026-12-09

This spec covers the database half of 1.1: tables, helpers and RLS. The OTP login screens
and rate limits are part 2 (needs the DLT-registered SMS provider from 0.4).

## Tables
- `organizations` — one PG business; the isolation boundary.
- `profiles` — one row per `auth.users` row (display name, phone). Not org-scoped; a user sees
  their own profile and profiles of people in their orgs.
- `memberships` — `(org_id, user_id, role, status)`; role `owner | warden`; unique per org+user.
- `properties` — minimal columns now (name, city, address); billing columns arrive in 1.3.
- `membership_properties` — which properties a warden is assigned to.
- `audit_log` — append-only, partitioned monthly by `created_at`.

## Helpers (`security definer`, `search_path = ''`)
- `auth_org_ids()` → orgs where the caller has an active membership.
- `auth_property_ids(org_id)` → owners: all properties of the org; wardens: assigned ones.
- `auth_is_owner(org_id)` → boolean.
- `create_organization(name)` → creates org + owner membership + audit entry; the only way
  to insert into `organizations` (called on first login).
- `write_audit(org_id, action, entity, entity_id, details)` → internal, not granted to clients.

## RLS
Enabled **and forced** on every table above, default deny.

| Table | Owner | Warden |
|---|---|---|
| organizations | read, update own | read own |
| memberships | read all in org | read own row only |
| properties | read/insert/update in org | read assigned only |
| membership_properties | read/insert/delete in org (assign, unassign) | read own rows |
| audit_log | read in org | none |
| profiles | own + co-members | own only |

No client `DELETE` on any of these tables except `membership_properties` (owner unassigns a warden). `audit_log` has no client `INSERT`/`UPDATE`/`DELETE`.

## Done when
pgTAP proves: org A's owner reads zero rows of org B on every table; a warden reads only
assigned properties; a warden reads no audit log; clients can't insert into `organizations`
or `audit_log` directly.
