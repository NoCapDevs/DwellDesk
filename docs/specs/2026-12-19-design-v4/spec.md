# Spec: Design Lock V4 (roadmap 0.3)

Reference: [DwellDesk Prototype V4](../../design/DwellDesk%20Prototype%20V4.html).
Replaces the 9 Dec look (deep green, Manrope + Inter, phone-width only).

## Goal

Every existing screen (owner, warden, resident link, joining link, sign-in) takes the V4 look
and words, on a 390px phone and at full width on a desktop. No feature changes: the screens
for new roadmap items are built later, already in V4.

## Tokens (`packages/ui/src/tokens.css`)

| Token | Value | Use |
|---|---|---|
| `ground` | #FBF8F3 | page background (cream) |
| `surface` / `surface-2` | #FFFFFF / #F4EFE7 | cards / quiet fills, selected nav |
| `line` / `line-strong` | #E8E1D6 / #D9D0C2 | borders / input borders |
| `ink` / `ink-muted` / `ink-faint` | #16181D / #65605A / #8A8378 | text |
| `primary` | #C4501A | buttons and links (white text passes AA) |
| `primary-hi` | #F27438 | highlight: wordmark lintel, focus ring, "due" pips |
| `primary-tint` | #FDE7DA | selected choice background |
| `ok` / `ok-tint` | #1F6B47 / #DDF4EF | paid, done |
| `mint` | #9CE0D8 | paid / confirmed fills |
| `due` / `due-tint` | #A8410F / #FDE3D5 | rent due |
| `notice` / `notice-tint` | #7A5600 / #FDF1CC | on notice, waiting |
| `mustard` | #F6C343 | waiting fills |
| `info` / `info-tint` / `cobalt` | #4350D6 / #E7E9FD / #5865F2 | reserved, information |
| `danger` | #B42318 | errors, "not received" |

Radii: 6 / 10 / 14 px and pill. Type: Plus Jakarta Sans for text, Space Grotesk for headings,
numbers and the wordmark (both via `next/font/google`, no new dependency). Body 16px.

Colour is still always paired with a word.

## Brand

- Wordmark: "dwelldesk", Space Grotesk Bold, lowercase, tracking −0.045em, with a
  terracotta (#F27438) lintel over "ll". There is no separate symbol.
- App icon (manifest, favicon): the wordmark doesn't fit a square, and the icon is an open
  question in the roadmap. Interim: an ink square with "ll" and the lintel, in cream.
- Sign-in email: plain "dwelldesk" wordmark text in ink.

## Shell

- **Phone (< 900px):** sticky cream top bar with the wordmark, the PG name and area below
  it (tap to switch PG for owners), and an account button. Bottom nav with icons and labels.
- **Desktop (≥ 900px):** left sidebar (248px) with the wordmark, nav, and an account card at
  the bottom; the top bar shows the PG name and area; content up to 1120px wide. No bottom
  nav.
- Resident and joining-link pages: no staff nav; same top bar with the wordmark and the PG.
- Every screen still shows DwellDesk + PG name + location (mission).

## Components

- Buttons: primary terracotta with white text; secondary white with a strong border; ghost.
  44px minimum, 10px radius. The one main action stays full width on phones.
- Cards: white, 1px line, 14px radius. Status pills: V4 badge colours (paid, due, notice,
  vacant, info, maintenance), each with its word.
- Sheet: bottom sheet on phones, right-hand drawer (460px) on desktop.
- Toast: ink background, white text; top on phones, bottom on desktop.
- Inputs: 48px, strong border, ink border and terracotta glow on focus.

## Words

Screens say **PG** (not building/property) and **resident** (not tenant). Owner nav: Home,
Rooms, Rent, Staff, PG. The database and code names stay (`properties`, `tenancies`).
Legal text (privacy notice) keeps its approved wording except "PG".

## Done when

- All screens use V4 tokens; no old green, saffron or old fonts remain.
- Desktop at 1280px shows the sidebar and full-width content; 390px shows the bottom nav with
  no horizontal scroll.
- e2e suite passes with the new words; screenshots of owner home, bed board, rent, resident
  page and sign-in at 390px and 1280px.
