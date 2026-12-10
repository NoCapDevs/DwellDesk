# Spec: Billing engine core (roadmap 1.10)

Status: **Draft — awaiting owner approval** · 2026-12-09

## Goal
Pure functions in `packages/core/src/billing` that turn a tenancy's terms and bed
assignments into exact invoice lines for one billing period. No I/O, no framework imports,
no floats in money paths.

## Concepts
- **Business date** (`LocalDate`): `YYYY-MM-DD` string, always meaning a day in Asia/Kolkata.
  Ranges are inclusive on both ends: `{ from, to }`; an open-ended range has `to: null`.
- **Billing mode** (per property):
  - `calendar`: periods are calendar months. Due date = property `dueDay` of that month
    (clamped to the month's last day).
  - `anniversary`: periods start on the tenancy's join day-of-month. If that day doesn't exist
    in a month (e.g. 31st in Feb) the period starts on the month's last day. Due on period start.
- **Pro-rata**: `monthlyRent × occupiedDays ÷ daysInPeriod`, where `daysInPeriod` is the real
  number of days in that period (28–31). Months follow the calendar, never "30 days".

## Rules
1. A period's chargeable days = period ∩ tenancy stay ∩ each bed assignment.
2. Lines split at every term change and every assignment change inside the period, so a rent
   change on the 15th produces two lines with their own dates.
3. Each line amount is computed exactly as a rational and **rounded once, at line level,
   half-up to whole rupees**. Invoice total = Σ lines (no invoice-level rounding).
4. A full period at one term yields exactly the monthly rent (no rounding drift).
5. Add-ons on a term (e.g. food) are pro-rated the same way, as their own lines.
6. Late fee rules: `none`; `flat` (one-time amount after `graceDays` past due);
   `perDay` (amount per day after `graceDays`, capped). Only applies when something is still
   outstanding. Late fee is a whole-rupee amount.

## Invariants (property tests, fast-check)
- Σ line days over a fully-occupied period = days in period.
- Full period, single term → rent line = monthly rent exactly.
- Every line amount is a non-negative multiple of 100 paise and ≤ the term's monthly amount.
- Invoice total = Σ line amounts.
- Pro-rata is monotonic in days.
- Splitting a period at any day changes the total by at most ₹1 per extra line (rounding bound).

## Done when
Property tests pass; ≥ 95% branch coverage on `packages/core/src/billing` and `money`.
