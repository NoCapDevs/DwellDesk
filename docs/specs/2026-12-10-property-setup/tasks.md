# Tasks: Property setup

- [x] `packages/core/src/property`: `parseRoomList`, `bedLabels`, UPI ID validation
- [x] Migration: property billing columns, floors, rooms, beds, `add_rooms_bulk()`
- [x] Money settings in owner-only `property_settings` (wardens never read UPI ID or late fee)
- [x] pgTAP: isolation, warden scope, bulk add all-or-nothing, uniqueness
- [x] `/owner/setup` property form (create + edit)
- [x] `/owner/beds` rooms list + bulk add sheet
- [x] Seed: demo org gets 2 properties, 60 beds
