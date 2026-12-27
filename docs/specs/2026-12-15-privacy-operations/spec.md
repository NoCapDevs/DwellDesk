# Privacy operations (part 1)

Roadmap **1.19**, the parts that don't need `apps/worker`: deleting old ID photos, and the
owner's data export. Consent withdrawal waits for the legal opinion (open question "ID
retention period"); the privacy notice already says "ask your PG".

## ID photos: deleted after a tenant leaves

- New Building setting: **Delete ID photos __ days after a tenant leaves** (default 180,
  30–3650). The privacy notice's "within 180 days" stays true at the default.
- An ID file is **due for deletion** when:
  1. its tenant has left (move-out settled) and `move_out_date + retention days` has passed;
  2. the booking was cancelled (never joined);
  3. it was replaced by a new photo (the owner asked for a new ID); or
  4. the person was turned down in the residents' week, so they never had a stay.
- Until the worker exists, the owner presses the button (same pattern as "Create bills",
  see decisions): owner home shows **"N old ID photos to delete"** → `/owner/privacy` lists
  them (name, why) → **Delete N ID photos**.
- How the delete is safe:
  - `begin_id_deletion(property)` (owner only) stamps the due files `deleting_at = now()`
    and returns their paths; audit `id.deletion_started`.
  - Storage lets the owner remove (and, as the Storage API needs, select) a file in `ids`
    only while it is stamped (5 minutes) and still due. No other route deletes or reads.
  - The server removes the files with the owner's session (Storage API; direct SQL deletes
    of storage rows are blocked by Supabase).
  - `finish_id_deletion(ids)` marks a document `deleted` only if its file is really gone;
    one audit `id.deleted` per file.
- A deleted ID shows "Deleted" on the review page; it can't be viewed.

## Data export (owner only)

- `/owner/privacy` → **Download**: *Tenants*, *Bills*, *Payments*, as CSV for the current
  building. Wardens can't reach it (owner route + RLS).
- Every download writes audit `export.created` with the kind **before** the file is sent.
- Contents: never ID numbers (none are stored), no ID images, no ID type. Money in rupees
  with 2 decimals; dates `YYYY-MM-DD`.
  - Tenants: name, phone, email, room, bed, status (Applied / Staying / Left / Cancelled),
    joined, leaving, monthly rent.
  - Bills: tenant, room, bed, what, from, to, due, amount, paid, still owed.
  - Payments: tenant, room, bed, paid on, amount, method, UPI reference, status, entered by.
- CSV cells that start with `=`, `+`, `-`, `@`, tab or CR get a leading `'` so spreadsheet
  apps don't run them as formulas (pure `toCsv` in core, tested).

## Not in this part

- Automatic (scheduled) deletion: waits for the worker host.
- Consent withdrawal and erasing a former tenant's name/phone: waits for the legal opinion
  (financial records must be kept).
