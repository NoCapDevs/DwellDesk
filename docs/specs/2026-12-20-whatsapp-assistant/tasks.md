# Tasks: WhatsApp assistant week 1

- [x] Migration: `property_settings.whatsapp_assistant`, `wa_identities`, `wa_messages`, `wa_pending_actions`
- [x] Functions: `start_wa_link`, `unlink_wa`, `my_wa_links`; webhook `wa_inbound`, `wa_reserve_reply`, `wa_reply_result` (key-checked)
- [x] pgTAP: RLS, slots, code expiry, access re-check, dedupe, unknown once a day, 24-hour window, caps
- [x] Seed: local Vault key; pilot flag on the seed PG
- [x] Web: signature check, sender (graph and log), webhook route
- [x] Web: WhatsApp page for owner and warden, Account menu link
- [x] Unit tests: signature, payload parsing, link-code parsing
- [x] e2e at 390px: owner gets a code, signed webhook links it, page shows Connected, unlink
- [x] Docs: roadmap entry and decisions log, build status, setup steps for Meta and Vault
