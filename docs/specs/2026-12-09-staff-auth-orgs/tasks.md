# Tasks: Staff auth and orgs — database baseline

- [x] Migration `0001_baseline.sql`: `uuid_v7()`, tables, helpers, grants, RLS (enabled + forced)
- [x] `audit_log` partitioned monthly + `ensure_audit_partition(month)` + default partition
- [x] `create_organization(name)` writes org, owner membership and audit entry in one transaction
- [x] pgTAP `rls_orgs.test.sql`: cross-org isolation, warden scope, no direct inserts
- [x] Seed: demo users / org for local dev
- [ ] Part 2: OTP login UI, first-login org creation screen, rate limits (after SMS provider)
