# Spec: Sign in and create an account; owners, PGs and wardens (roadmap 1.1, 1.2)

Reference: the access screens in the [V4 prototype](../../design/DwellDesk%20Prototype%20V4.html)
(`loginView`). Replaces the 12 Dec flow where anyone who signed in was asked to name a PG.

## Rule

What a person can open comes from their account, never from a button they pressed. An
"account" is a DwellDesk membership (owner or warden) or, from roadmap 1.7, a resident's
linked stay. A Supabase sign-in identity on its own is not an account.

## Screens

| Route | Screen |
|---|---|
| `/login` | **Welcome to DwellDesk**: *Sign in* (we'll recognise you) · *Create an account* (register your PG) |
| `/login/sign-in` | Email (or mobile once SMS is live) → 6-digit code → lands where the account says |
| `/login/create` | **Who are you?** *I own or run a PG* · *I'm a warden* · *I live in a PG* |
| `/login/create/owner` | Email → code → **Almost there**: your name, PG or hostel name, area and city → setup |
| `/login/create/warden` | "No sign-up needed": your owner adds your email; then sign in |
| `/login/create/resident` | "Your PG sends you a link": joining link or the PG's WhatsApp group link |
| `/welcome` | After a code, when there's no account: **No account for this login** (create an owner account here, or try another email). With `?as=owner`: the owner details form. If the email already has an account: **You already have an account** → *Sign in instead* |
| `/hello` | A warden's first sign-in: "Rajesh added you as warden at Oakwood Hostel", what they can do, what stays with the owner → *Let's go* |

After a code: active membership → its area (`/owner`, `/warden`; a warden who hasn't seen
`/hello` goes there first). No membership → `/welcome`.

Signing in with an unknown email still creates a Supabase identity (needed so invited
wardens can sign in the first time); it has no account and sees "No account for this login".

## Data

- `create_owner_account(full_name, pg_name, area_city)`: signed-in user with **no active
  membership** only (else `23505` "This email already has an account"). Creates the
  organization (named after the PG), the owner membership, the first PG (`properties`:
  name, `city` = text after the last comma, `area` = text before it), its settings, and sets
  `profiles.full_name`. Audited (`org.created`, `property.created`). Returns the PG id.
- `properties.area` (optional). Headers show "PG · area, city" when there's an area.
- `staff_invites.full_name`: the owner adds a warden by **name + email + PG**.
  `invite_staff_email` takes the name.
- `memberships.added_by`, `memberships.welcomed_at`. Accepting an invite records who added
  them and copies the name to an empty profile. Existing memberships count as welcomed.
- `staff_welcome()`: the current user's first unwelcomed membership: their first name, who
  added them, role, and the PGs (name, area, city). `mark_welcomed(membership_id)`: own
  membership only.
- The old `create_organization` stays for the seed but the app no longer calls it.

## Owner's Staff screen

- Add a warden: name, email, PGs.
- Pending invites show the name and a **Not signed in yet** badge.
- Remove: access ends at once (RLS reads active memberships). An open warden screen
  refreshes every minute, so a removed warden is moved out within a minute.

## Shell

The sidebar account card shows the person's name and "Owner · Sunrise PG" / "Warden".

## Not in this item

Resident accounts are created on the joining and residents' links (1.6, 1.7). Phone sign-in
waits for SMS (DLT). Owner verification is not done (decision 18 Dec).

## Done when

- e2e: create an owner account end to end; an existing owner trying to create an account
  is told to sign in instead; an unknown email gets "No account"; a newly added warden sees
  the welcome once, then their area; a removed warden is moved out.
- pgTAP: create_owner_account (creates, refuses a second account, validates), invite name,
  accept sets added_by and name, staff_welcome only for yourself, mark_welcomed only yours;
  PG A can't read PG B (existing).
