# Import existing tenants

Roadmap **1.6**. Done when 25 existing tenants import with correct opening balances and
deposits.

## Goal

An owner moving from a register or Excel pastes their tenant list once and starts the next
rent month in DwellDesk with the right dues and deposits.

## Screen: Beds › Import tenants (owner)

1. *Copy the columns* hint: **Room, Bed, Name, Mobile, Joined, Rent, Deposit, Dues today**,
   one tenant per row, pasted straight from Excel or Google Sheets (tab-separated) or typed with
   commas. A header row is skipped if present.
   - Joined: `15/03/2025`, `15-03-2025`, `2025-03-15` or `15 Mar 2025` (day first, Indian
     style).
   - Amounts in rupees, with or without commas. Deposit and Dues may be empty (0).
   - *Dues today* is everything they owe right now, this month included if unpaid.
2. *Check* shows each row as it will be imported (Room 101 · A, Asha Rao, ₹9,000 rent,
   ₹10,000 deposit, ₹4,500 due), with plain errors per row ("Row 3: Room 105 has no bed C",
   "Row 4: this bed is taken", "Row 6: mobile number is not valid"). Rows with errors block the
   import.
3. *Import N tenants* imports all rows in one go, or none if anything fails.

## What each row creates

- Tenant, tenancy, active bed assignment and first rent term (same rules as *Add tenant*).
- `bill_from` = the first day of the **next** billing period, so DwellDesk never re-bills
  months the owner already collected for.
- If dues > 0: an `opening` bill, due today, with one line *Earlier dues*.
- If deposit > 0: a `deposit_ledger` row (`received`, note "Held before DwellDesk").
- One audit entry per tenant (`tenancy.imported`).

## Rules

- Owner only; at most 300 rows per import; the building must have a billing mode.
- Phone, rent and date rules as in *Add tenant*; join date not in the future; whole rupees.
- A person already staying or a bed already taken fails that row (and therefore the import).

## Done when

- pgTAP: an import of several rows creates the right dues, deposits and `bill_from`; a bad row
  rolls back everything; a warden can't import.
- Unit tests for the paste parser (tabs, commas, header, Indian dates, amounts, errors).
- 390px: paste 3 rows, check, import, and see them on the bed board and the Rent tab.
