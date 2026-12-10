# Spec: Property setup (roadmap 1.3)

Status: **Draft — awaiting owner approval** · 2026-12-10

## Goal
An owner sets up a 30-bed building in under 10 minutes: details once, then rooms in bulk.

## Property fields
Name, city, address, **UPI ID** (where tenants pay), payee name (shown in the UPI app),
**billing mode** (`calendar` — everyone pays for the calendar month; `anniversary` — each
tenant's month starts on their joining day), **rent due day** (1–31; clamped in short
months), **notice period** days (default 30), **lock-in** months (default 0), **late fee**:
none / flat ₹ after N days / ₹ per day after N days with an optional cap.

Default billing mode is an open question in the roadmap; the form has no preselection so
the owner chooses.

## Structure
`floors (property, name, sort)` → `rooms (floor, name, sort)` → `beds (room, label, blocked,
blocked_reason)`. Names are unique within their parent. Bed status is **not** stored: the
bed board view (1.4) derives it; `blocked` is an owner input, not a status.

## Bulk add
One line per floor: floor name, room numbers as a range or list (`101-110`, `G1, G2, G5`),
beds per room (1–12). Beds are labelled A, B, C… Preview shows the count
("10 rooms, 30 beds") before saving. Adding to an existing floor skips rooms that already
exist and says so. Parsing is a pure function in `packages/core`.

## Permissions
Owners create and edit everything. Wardens read floors/rooms/beds of their assigned
properties only, and never see the UPI ID or late-fee settings (they don't need them).
All writes go through RLS as the signed-in owner; bulk add is one `security definer`
function so it's all-or-nothing.

## Done when
pgTAP covers isolation and warden scope for floors/rooms/beds; a 30-bed building
(3 floors × 10 rooms × 1–3 beds) is set up through the UI in a few minutes.
