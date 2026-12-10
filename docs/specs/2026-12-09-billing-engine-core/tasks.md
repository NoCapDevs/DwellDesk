# Tasks: Billing engine core

- [x] `money`: `Paise` branded type, `rupees()`, `roundHalfUpToRupee()`, `formatINR()`
- [x] `dates`: `LocalDate`, `daysInMonth`, `addDays`, `addMonthsClamped`, `diffDays`, `todayInKolkata`, range intersection
- [x] `billing/periods`: `periodFor(mode, anchor, date)`, `periodsBetween`, `dueDateFor`
- [x] `billing/prorata`: exact pro-rata with line-level rounding
- [x] `billing/invoice`: `buildInvoiceLines({ period, stay, terms, assignments })`
- [x] `billing/lateFee`: `lateFeeFor(rule, dueDate, asOf, outstanding)`
- [x] Unit tests incl. month-end, leap-year, 31-day cases; fixed clock in Asia/Kolkata
- [x] fast-check property tests for the invariants in `spec.md`
- [x] Coverage thresholds 95% branches enforced in `vitest.config.ts`
