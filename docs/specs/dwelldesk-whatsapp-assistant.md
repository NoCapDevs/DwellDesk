# DwellDesk WhatsApp assistant: implementation plan

26 December 2026

The build is 14 small tasks over 5 weeks for one developer, from 26 January to 2 March 2027. The dates assume the web app is live on 25 January. If that moves, these move with it.

**Rules that never change**

- Any number of PGs, all served by one DwellDesk WhatsApp number.
- Only the owner and one warden per PG can ask questions.
- Fixed rules only. No AI model, and no tenant data goes to an AI company.
- DwellDesk sends only the nine automatic messages in this file. No automatic summaries.
- The owner approves every new tenant.

## What it does

Six answers and three actions. Everything else opens the right page in the web app.

| Menu item | Kind | Words it understands | Owner | Warden |
| --- | --- | --- | --- | --- |
| Today | Answer | hi, today, aaj | Yes | Yes, no money totals |
| Rent due | Answer | rent due, baaki, pending, kisne nahi diya | Yes | Yes, no total |
| Empty beds | Answer | empty, khaali, vacant | Yes | Yes |
| Find resident | Answer | a name or room: rahul, 204 | Yes | Yes |
| Complaints | Answer | complaint, problem, shikayat | Yes | Yes |
| Cash with warden | Answer | cash kitna, cash with suresh | Yes | Own cash only |
| Record cash | Action | cash 6000 rahul | Yes | Yes, then the owner approves |
| Approvals | Action | approve, approval | Yes | No |
| Complaint fixed | Action | 204 fixed, 204 theek | Yes | Yes |

**Web app only:** joining links, PG setup, ID photos, changing rent, locking the resident list and exports. A joining link needs rent, move-in date and amenities, which is easier on a form.

**Two people per PG:** the owner and one warden chosen by the owner. Other wardens use the web app. If the owner runs the PG alone, only the owner is linked. The owner can change the chosen warden at any time.

**No automatic summaries:** the Today answer comes only when someone asks for it.

**Tenants can’t ask questions.** They only receive the messages listed under The nine automatic messages. If a tenant types something, they get a link to their resident page, at most once a day. Voice notes are left out.

## How a message is handled

1. **Receive.** Meta sends the message to DwellDesk’s webhook. DwellDesk checks Meta’s signature and ignores repeats.
2. **Identify.** The sender must be the owner or the chosen warden of a PG. This is checked again on every message.
3. **Match.** A menu tap runs directly. Typed text is matched against the word list, then against that PG’s resident names and room numbers. Small spelling mistakes are allowed.
4. **Fetch.** DwellDesk runs a fixed database query with the sender’s own access rights.
5. **Reply.** The result fills a fixed message with a Menu button. Long lists show the first 10 and a link to the rest.

**If nothing matches,** it never guesses. It says “I didn’t get that. Pick one:” and shows the menu. The message is logged so the word can be added.

**If two residents match,** it shows both as buttons, such as “Rahul · 204” and “Rahul · 311”.

**If someone has more than one PG,** the assistant asks which one and remembers it. Every reply starts with the PG’s name, and the menu has a Change PG option. Confirm buttons stay tied to the PG they were created for.

### Example: recording cash

1. The warden types “cash 6000 rahul”.
2. The assistant replies “Record ₹6,000 cash from Rahul, room 204?” with **Confirm** and **Cancel**.
3. The warden taps **Confirm**. DwellDesk saves it once, even if the button is tapped twice.
4. The owner sees it under Approvals and taps **Approve** or **Send back**.

Typing “yes” or “haan” saves nothing. A Confirm button stops working after 15 minutes.

## Architecture

A new PG needs no new number, server or code.

```
Owner, one warden and tenants of each PG
                  |
Meta WhatsApp Cloud API (one DwellDesk number)
   | message in                   ^ reply out
   v                              |
Webhook                         Sender
   |                              ^
   v                              |
Message queue --> Assistant worker --> Outbox
                        ^
                        |
                        v
                 DwellDesk database
```

| Part | Built with | Rule |
| --- | --- | --- |
| Webhook | Next.js on Vercel, Mumbai | Saves the message, queues it and answers Meta at once; does no other work |
| Message queue | `pgmq` in Supabase | One person’s messages run in order; different people run side by side |
| Assistant worker | `apps/worker` | Holds nothing in memory, so more copies can be added when it gets busy |
| Database | Supabase Postgres | Queries run with the sender’s access; row-level security keeps each PG separate |
| Outbox and sender | Existing outbox table and worker | Every message is saved before sending and retried if it fails |

**If something fails:** Meta’s repeated messages are saved once. A failed job is retried, then listed for a founder to check. If WhatsApp is down, the web app keeps working.

## Ready before 26 January

**From the founders**

- [ ] DwellDesk’s own number is registered with Meta, with INR billing and a payment method
- [ ] The test number works with the developer’s phone
- [ ] The 10 templates below are submitted to Meta for approval
- [ ] 100 real messages are collected from owners and wardens, in their own words
- [ ] Business verification has started, or the company registration date is known

**From the web app**

- [ ] Residents, rooms, rent and complaints work
- [ ] Warden cash entries and owner approval work
- [ ] The tenant bill page, payment proof and receipts work
- [ ] The joining form asks tenants to agree to WhatsApp messages

The assistant only reads and changes what the web app already has. If one of these pages is late, leave out the messages that depend on it and build the rest.

## Meta setup

A founder can do steps 1 to 4 now.

1. Create a Meta developer account and a Business app, then add WhatsApp. Use the free test number for development.
2. Buy a new SIM for DwellDesk. Never use a personal number, because an API number can’t be used in the normal WhatsApp app.
3. Add the number, verify it by code, register it and set a 6-digit PIN. Keep the PIN safe.
4. Set billing to INR and add a payment method. Accounts on another currency [stop working from 1 January 2027](https://support.kommo.com/docs/updated-pricing-rules-for-whatsapp-business).
5. Register the company, then complete Meta business verification. Do this before about 6 PGs are live.
6. Submit the 10 templates in this file for approval as utility templates, with no promotional wording.
7. The developer creates a permanent access token, connects the webhook and stores the keys in the hosting settings. Keys never go in code or chat.

Keep two setups: Meta’s test number for development and the real number for live PGs.

## Build tasks

Do them in this order. Each task is one spec and one pull request.

### Week 1: foundation (26 Jan to 1 Feb)

| No. | Build | Where | Done when |
| --- | --- | --- | --- |
| 1 | The five tables below, with access rules and tests | `supabase/migrations` | A second owner or a second warden for one PG is refused by the database |
| 2 | Webhook: check the signature, save, queue, answer Meta | `apps/web/app/api/wa/webhook` | The same message sent twice is saved once |
| 3 | Sender: read the outbox, send, retry, record delivery | `apps/worker/wa/send` | A failed send is retried; a restart loses nothing |
| 4 | Linking in web Settings: owner links, then picks one warden | `apps/web` Settings | An owner links in under a minute with no help |

### Week 2: answers (2 to 8 Feb)

| No. | Build | Where | Done when |
| --- | --- | --- | --- |
| 5 | Matcher: buttons, word list, names and rooms | `packages/assistant/match` | 90 of the 100 real messages match correctly and none match wrongly |
| 6 | Six answers with fixed wording | `packages/assistant/answers` | Every figure equals the same figure on the web |
| 7 | Menu and Change PG | `packages/assistant/menu` | An owner with 2 PGs always sees the right PG’s name |

### Week 3: actions (9 to 15 Feb)

Trial PGs start using the answers this week.

| No. | Build | Where | Done when |
| --- | --- | --- | --- |
| 8 | Confirm step: save the pending action, run it once on tap | `packages/assistant/actions` | Double taps and expired buttons change nothing |
| 9 | Record cash, approvals, complaint fixed | Same, calling `packages/core` | The record matches one made on the web |

### Week 4: automatic messages (16 to 22 Feb)

| No. | Build | Where | Done when |
| --- | --- | --- | --- |
| 10 | Nine automatic messages from real events | `apps/worker/wa/events` | One event sends one message, and every button works |
| 11 | Consent, off switches, daily limit and email fallback | `apps/worker`, web Settings | A person who switched messages off gets none |
| 12 | Founder page: unmatched messages, failures, usage per PG | `apps/web` internal area | A founder can find a failed message in a minute |

### Week 5: launch (23 Feb to 2 Mar)

| No. | Build | Where | Done when |
| --- | --- | --- | --- |
| 13 | Load and security tests with 500 sample PGs | Staging | 95% of replies arrive within 5 seconds; no data crosses PGs |
| 14 | Release to all PGs | Production | The launch checklist in this file is ticked |

The `dwelldesk-whatsapp-starter` code is only a base. Remove its fixed list of 2 PGs, 900-reply stop and in-memory storage in week 1.

## Database tables

The key on `wa_pg_access` is what limits each PG to one owner and one warden. Change names to match the existing schema where needed.

```sql
create table wa_identities (          -- one linked phone
  id uuid primary key,
  user_id uuid not null unique references users,
  phone text not null unique,          -- with country code
  active_property_id uuid references properties,
  consent_at timestamptz not null,
  auto_messages_on boolean not null default true
);

create table wa_pg_access (           -- who can ask questions
  org_id uuid not null,
  property_id uuid not null references properties,
  role text not null check (role in ('owner', 'warden')),
  user_id uuid not null references users,
  primary key (property_id, role),     -- one owner, one warden
  unique (property_id, user_id)
);

create table wa_link_codes (          -- 10-minute linking codes
  code_hash text primary key,
  user_id uuid not null references users,
  expires_at timestamptz not null,
  used_at timestamptz
);

create table wa_messages (            -- every message in and out
  id uuid primary key,
  org_id uuid,                         -- empty for unknown senders
  property_id uuid,
  identity_id uuid references wa_identities,
  direction text not null check (direction in ('in', 'out')),
  wa_message_id text unique,           -- Meta's id; stops repeats
  template text,
  body text,                           -- deleted after 90 days
  matched_as text,                     -- empty = not understood
  status text not null,
  created_at timestamptz not null default now()
);

create table wa_pending_actions (     -- waiting for Confirm
  id uuid primary key,
  org_id uuid not null,
  property_id uuid not null references properties,
  user_id uuid not null references users,
  action text not null,
  details jsonb not null,              -- money in paise
  expires_at timestamptz not null,
  done_at timestamptz
);
```

- Turn on and force row-level security on every table. Owners can read their own PG’s `wa_pg_access` rows. The other tables are closed to app users.
- Add a unique `dedupe_key` to outbox rows, made from the event, template and recipient, so one event can’t send twice.
- Add a `channel` column to `audit_log` with the values `web` and `whatsapp`.

## Linking a number

1. The owner opens **Settings, WhatsApp** on the web and agrees to receive messages.
2. DwellDesk shows a button that opens WhatsApp with “LINK 482913” already typed.
3. The owner presses send. The message itself proves the number is theirs.
4. DwellDesk checks the code, links the number and replies with the menu.
5. The owner picks one warden. That warden sees the same button in their own Settings.

A phone that sends 5 wrong codes is blocked from linking for an hour. Choosing a different warden removes the old one at once.

## Matching a message

Check in this order and stop at the first match:

1. **Button or menu tap:** run it directly.
2. **Action pattern:** “cash 6000 rahul” or “204 fixed”. Read 6000, 6,000 and 6k as the same amount.
3. **Word list:** words such as “baaki” or “khaali”.
4. **Name or room** in the current PG.
5. **Nothing matched:** show the menu and log the message.

- If a message fits two menu items, show both as buttons.
- Allow one wrong letter in words of 5 letters or more. Never correct amounts or room numbers.
- Typing “approve” shows the waiting items. It never approves anything by itself.
- Keep the word list in one file, so adding a word needs no other change.

## The nine automatic messages

They need 10 Meta templates, because an approved payment and a payment sent back use different wording. Submit all of them as utility templates. Text in brackets is filled in by DwellDesk.

| Template | To | Text | Buttons |
| --- | --- | --- | --- |
| `cash_approval` | Owner | [Suresh] recorded ₹[6,000] cash from [Rahul], room [204], at [Skyline PG]. Approve only after you receive the money. | Approve, Send back |
| `proof_approval` | Owner | [Karan], room [204], sent proof of ₹[9,500] for [December] rent at [Skyline PG]. Check your bank or UPI app before approving. | Approve, Send back, View proof |
| `new_tenant` | Owner | [Aditi] has joined [Skyline PG], room [101]. Rent ₹[10,500], standard rent ₹[10,500], deposit ₹[21,000], moving in [1 Jan]. View the details before approving. | Approve, Flag, View details |
| `complaint_late` | Owner | A complaint from room [204] at [Skyline PG] has been open for more than 48 hours: [geyser not working]. Open it to see the details. | View complaint |
| `complaint_new` | Warden | New complaint from room [204] at [Skyline PG]: [geyser not working]. Update it when the work is done. | Mark fixed, View complaint |
| `cash_sent_back` | Warden | The owner sent back your entry of ₹[6,000] from [Rahul], room [204]. Reason: [amount is wrong]. Open the entry to correct it. | View entry |
| `rent_due` | Tenant | Hi [Karan], your [December] rent for [Skyline PG] is ₹[9,500], due by [5 Jan]. Open the bill to pay and send proof. | View bill |
| `payment_approved` | Tenant | Hi [Karan], your payment of ₹[9,500] for [December] rent is approved. Your receipt is ready. | View receipt |
| `payment_sent_back` | Tenant | Hi [Karan], your payment proof for [December] rent was sent back. Reason: [amount is different]. Open the bill to send it again. | Send again |
| `complaint_fixed` | Tenant | Hi [Karan], your complaint about [geyser not working] is marked as fixed. Is it working now? | Yes, fixed; Not fixed |

**Rules for buttons**

- **Send back** asks for a reason from a short list: money not received, amount is wrong, or wrong tenant.
- **Approve** first checks that the item is still waiting. If it was handled on the web, the reply says who did it and when.
- **View** buttons carry a random code, never a name or bill number. Owner and warden pages always need sign-in.

**Approving new tenants**

- The owner approves every new tenant, even when the rent is standard. Only the owner can approve, on WhatsApp or on the web.
- The tenant can move in while approval is waiting. If the rent differs from the standard, bills use the standard rent until the owner approves.
- **Flag** keeps the tenant unapproved and tells the owner to speak to the warden.

**Rules for sending**

- Send between 9 am and 8 pm. Hold night messages until morning.
- Send `rent_due` once per bill, spread over the 3 days before the due date.
- Send approvals first, then warden and tenant updates, then rent messages.
- Retry after 1, 5 and 30 minutes. After that, send an email and show the failure on the founder page.
- When Meta’s daily limit is nearly used, keep the last 30 places for approvals and send the rest by email.

**Consent**

- Owners and wardens agree when linking their number. Tenants agree on the joining form.
- Anyone can switch automatic messages off and still see everything on the web.

## Safety rules

- **Linking:** the owner and chosen warden each link their own number from the web app with a code that lasts 10 minutes. Tenants use the mobile number on their DwellDesk account.
- **Removal:** a warden removed on the web loses WhatsApp access on the next message.
- **Little tenant data:** replies show first name, room and amounts. They never show ID photos, phone numbers or family contacts. Meta carries these messages, so the privacy notice must mention WhatsApp.
- **Full record:** each action shows on the web as done through WhatsApp, with the person and time.
- **Off switches:** one for a single PG, one for automatic messages and one for the whole assistant.

## Limits as DwellDesk grows

DwellDesk sets no limit on the number of PGs. Meta’s limit on messaging people first is the one to plan for, because tenants’ rent messages go out together.

| Meta limit | Today | What it means |
| --- | --- | --- |
| People DwellDesk can message first | [250 a day for a new business](https://developers.facebook.com/docs/whatsapp/messaging-limits), then 2,000, 10,000 and 100,000 | About 6 PGs of 40 tenants if all rent messages go on one day. A limit of 2,000 covers about 47. Business verification is one way to raise it |
| Replies to people who message first | Not counted in that limit | Owners and wardens can always ask questions |
| Speed | [80 messages a second per number](https://developers.facebook.com/documentation/business-messaging/whatsapp/throughput) | 500 PGs send about 13,000 messages on an average day, so one number is enough |

**Until the limit goes up:** approvals are sent first, and rent messages are spread over a few days. Anyone who can’t be messaged that day gets the same alert by email or on the web.

**Protection against misuse:** one person can send 20 messages a minute before the assistant pauses for them. A founder gets an email if a PG’s message count is unusually high for its size.

## Tests that must pass

- [ ] A warden asks for total collection and is refused
- [ ] A user of PG A asks for a resident of PG B and gets no hint that the person exists
- [ ] A removed warden taps an old button and nothing happens
- [ ] The owner approves on the web and WhatsApp at the same second; one payment is recorded
- [ ] Two Rahuls in one PG always produce a choice
- [ ] A tenant types “rent due” and gets only the resident page link
- [ ] Meta is unreachable for 10 minutes; every message arrives later, once
- [ ] A message with a wrong signature is rejected and not saved

**Launch checklist**

- [ ] A test with 500 sample PGs answers 95% of messages within 5 seconds
- [ ] A worker restart in the middle of the test loses no messages
- [ ] Failed sends and slow replies alert a founder
- [ ] Trial PGs have used it for 2 weeks with no wrong amounts

## Release steps

1. **Staging:** the developer and founders use the test number with sample PGs.
2. **Trial PGs, answers only:** from 9 February.
3. **Trial PGs, actions:** from 16 February, with a founder beside each owner the first time.
4. **Trial PGs, automatic messages:** from 23 February, in time for the March rent cycle.
5. **All PGs:** from 2 March.

To go back a step, switch off that part for the PG in Settings. The web app keeps working.

## First prompt for Claude Code

Save this file as `docs/specs/dwelldesk-whatsapp-assistant.md`. Then paste:

```
Read docs/product/techstack.md and docs/specs/dwelldesk-whatsapp-assistant.md.
We are building the WhatsApp assistant one task at a time.

Start with task 1 only: the five wa_ tables, row-level security and pgTAP tests.
First write spec.md and tasks.md for it and wait for my approval. Do not write code yet.

Rules for every task:
- No AI or LLM calls.
- One owner and one warden per PG, enforced by the database.
- The owner approves every new tenant. If roadmap.md says otherwise, follow this plan.
- Send only the automatic messages listed in the plan.
- Never call WhatsApp inside a request; use the outbox.
- Every action uses the same packages/core function as the web app.
- If the plan and the existing code disagree, stop and ask me.
```
