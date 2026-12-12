# Owner home

Roadmap **1.18**. The first screen an owner sees: what needs them today and how the month's
collection is going.

## Screen `/owner` (Today)

- **Finish setting up** (only while rent collection, rooms or tenants are missing): the
  setup checklist, with *Add your tenants* linking to the import.
- **Collection ring**: collected this month (confirmed payments dated this month) against
  what is still owed; words next to the ring, never colour alone.
- **To do** cards, each linking to where it is handled, most urgent first:
  1. *N payments to check* (waiting for the owner's OK)
  2. *N tenants are late*, with the overdue amount
  3. *N bills ready to create*
  4. *N leaving in the next 30 days*
  5. *N joining this week*
  6. *N empty beds*
  - Approvals of new tenants (1.9) and complaints over 48 hours (1.16) are added when those
    features exist.
- The building switcher stays in the header menu (when there is more than one building).

## Rules

- Owner only (it shows money). Read-only: opening it creates nothing.
- Reuses the Rent and Beds loaders, so the numbers match those screens exactly.
