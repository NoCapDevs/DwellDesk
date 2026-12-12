# Joining link, ID upload and owner approval

Roadmap **1.7**, **1.8**, **1.9**. A new tenant joins from a WhatsApp link without an app or
login, uploads one ID image, agrees to the privacy notice and house rules, and the owner approves.

## 1.7 Joining link

- **Who:** the owner or a warden of that building, from a **vacant** bed (or one that frees up
  before the joining date) on the bed board: *Send joining link*.
- **Invite:** bed, joining date (today to 90 days ahead), and, owner only, the agreed rent and
  deposit (wardens never see or set money). One open invite per bed: a new one replaces the old.
- **Token:** 256-bit random, base64url (43 chars); only its SHA-256 is stored. Shown once to the
  sender with a WhatsApp share link. Expires after **7 days** unless used. **One use:** after the
  form is sent it only shows that application's status (and allows an ID re-upload if asked).
- **Tenant form** (`/j/<token>`, 3 steps, works on a slow phone):
  1. *Your details*: name, mobile (+91), email (optional).
  2. *Your ID*: type (Aadhaar, PAN, driving licence, passport, voter ID, other) and **one**
     photo or PDF. The phone shrinks photos to at most 1600 px before sending. **No ID number is
     asked for or stored.**
  3. *Agree*: the privacy notice (versioned in code, `PRIVACY_NOTICE_VERSION`) and the building's
     house rules (set by the owner in Building settings). Both are recorded in `consents` with the
     version and a snapshot of the rules text.
- **On send:** tenant (reused if the mobile number belongs to a past tenant with no bed here),
  tenancy `pending`, bed assignment `reserved` from the joining date. The bed shows **Reserved**
  with their name. If someone else took the bed meanwhile, the database refuses (exclusion
  constraint) and the tenant is told to ask for a new link.

## 1.8 ID upload pipeline

- **Allowed:** JPEG, PNG or PDF, checked by their first bytes (not the file name), at most 5 MB.
- **Cleaning:** `sanitizeIdFile` in `packages/core` (pure, tested) rewrites JPEGs without
  APP1–APP13/APP15 and comment segments (EXIF, GPS, XMP, maker notes) and PNGs without text, time
  and EXIF chunks. Photos are already re-encoded by the phone (canvas → JPEG). PDFs are stored as
  checked. No image library is added (techstack rule: no new dependency without a proposal).
- **One-time upload slot:** the database issues an `id_documents` row (`awaiting_file`) with path
  `org/<org_id>/ids/<uuid>`. The bucket `ids` is private, limited to those 3 types and 5 MB. Its
  insert policy accepts a file only at a path that has an `awaiting_file` row less than 30
  minutes old; overwriting is not possible. The server (anon key, never the service key) uploads
  the cleaned bytes, then marks the row `uploaded` after checking the file exists.
- **Viewing:** owner only. `log_id_view` writes the audit entry `id.viewed` and returns the path;
  the bucket's select policy allows the owner to sign a URL only within 5 minutes of their own
  audit entry for that document; the signed URL lasts 5 minutes. **Wardens and tenants have no
  route to an ID image**: no table access to `id_documents`, no storage policy.
- **Statuses:** `awaiting_file` → `uploaded` → `accepted` (on approval) or `rejected` (owner asks
  for a new one, with a reason the tenant sees). A re-upload creates a new row.

## 1.9 Owner approval

- **Owner home:** *N new tenants to approve*. Review page per application: details, bed and
  date, consent time and version, ID type and *View ID*.
- **Approve** (needs an uploaded ID): rent (and deposit) prefilled from the invite.
  - tenancy `active`, assignment `active`, first rent term;
  - deposit > 0 → a **Security deposit** bill due on the joining date (kind `deposit`), paid like
    any bill. Deposit held = deposit ledger + the paid part of deposit bills; at move-out an
    unpaid deposit bill is cancelled, not owed;
  - the first (pro-rata) rent bill is created right away for that tenant;
  - the tenant link is issued, with a WhatsApp share button.
- **Ask for a new ID** (reason required) or **Cancel** the application (frees the bed).
- Everything is audited (`invite.created`, `tenancy.applied`, `id.viewed`, `id.rejected`,
  `tenancy.approved`, `tenancy.application_cancelled`).

## Done when

- Core tests: file type detection, metadata removal (EXIF/GPS gone, image data kept), size limit.
- pgTAP: invite rules (warden can't set money, one open per bed, expiry, one use); submit creates
  a reserved bed; double booking refused; upload policy (only an issued slot, only once); view
  policy (owner only, only after logging); warden has no access; approval creates terms, deposit
  bill and active assignment; settlement ignores an unpaid deposit.
- 390px browser test: warden sends link → tenant completes → owner views ID, approves → tenant
  page works. (The Playwright e2e of the roadmap stays to do with the other e2e tests.)
