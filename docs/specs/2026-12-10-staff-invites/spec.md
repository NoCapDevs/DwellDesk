# Spec: Staff invites and roles (roadmap 1.2)

Status: **Draft — awaiting owner approval** · 2026-12-10

## Goal
An owner adds a warden by phone number and picks which buildings they look after.
The warden signs in with that number and sees only those buildings.

## Data
`staff_invites`: `org_id, phone (+91…), role ('warden'), property_ids uuid[], status
(pending | accepted | revoked), invited_by, expires_at (14 days), accepted_at`.
One pending invite per org + phone.

## Functions (`security definer`, owner-checked, audited)
- `invite_staff(org_id, phone, property_ids)` → invite id. Rejects: not owner, bad phone,
  property not in org, phone already an active member.
- `accept_staff_invites()` → called after every sign-in; matches the signed-in user's phone,
  creates membership + property assignments, marks invite accepted, audits. Idempotent.
- `revoke_staff_invite(invite_id)`.
- `set_staff_properties(membership_id, property_ids)` → replaces a warden's assignments.
- `remove_staff(membership_id)` → membership `revoked`, assignments removed. Owners can't
  remove themselves.

## Screens (owner only)
`/owner/staff`: list of wardens (name or phone, buildings, "Waiting to sign in" pill for
pending invites) and **Add warden** sheet (phone + building checkboxes). Tap a warden →
change buildings or **Remove**.

The warden's navigation never contains Money, Tenants list, Staff or exports.

## RLS
`staff_invites`: owners read their org's invites; wardens nothing. No direct writes.

## Done when
pgTAP: a warden sees only assigned properties after accepting; an invite for org A can't be
read by org B; non-owners can't invite. e2e/manual: warden signs in and sees only their
building and no restricted screens.
