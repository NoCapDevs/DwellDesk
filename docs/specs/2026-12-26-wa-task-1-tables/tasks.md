# Tasks: WhatsApp task 1

- [x] Owner approves this spec
- [x] pgTAP tests for the rules in the spec
- [x] Migration: reshape the tables, `wa_pg_access`, `wa_link_codes`, `dedupe_key`, `audit_log.channel`
- [x] Update the existing functions; add `set_wa_warden`
- [x] Keep the WhatsApp page and webhook working; owner picks the warden
- [x] Text older than 90 days removed (function; scheduled with the worker)
- [x] Full checks and e2e; build status
