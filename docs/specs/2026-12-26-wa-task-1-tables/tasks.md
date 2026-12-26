# Tasks: WhatsApp task 1

- [ ] Owner approves this spec
- [ ] pgTAP tests for the rules in the spec
- [ ] Migration: reshape the tables, `wa_pg_access`, `wa_link_codes`, `dedupe_key`, `audit_log.channel`
- [ ] Update the existing functions; add `set_wa_warden`
- [ ] Keep the WhatsApp page and webhook working; owner picks the warden
- [ ] Text older than 90 days removed (function; scheduled with the worker)
- [ ] Full checks and e2e; build status
