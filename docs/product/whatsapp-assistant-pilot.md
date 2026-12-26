# WhatsApp assistant: 2-PG pilot plan

Dec 20, 2026 · @Om Aryan

The assistant goes live for 2 pilot PGs and 4 people (each PG’s owner and one warden) in 6 weeks of build after the DwellDesk web app is live, at ₹0 for WhatsApp and a few hundred rupees a month for AI. It starts read-only for 3 weeks, then adds actions with a Confirm tap. This is the small, first slice of the full plan in “DwellDesk WhatsApp assistant: implementation plan”.

> **Replaced on 26 Dec 2026** by [`docs/specs/dwelldesk-whatsapp-assistant.md`](../specs/dwelldesk-whatsapp-assistant.md):
> any number of PGs, fixed rules, no AI.

## Pilot scope

**Why it starts after the web app:** the assistant only answers from DwellDesk’s database. Until the 2 PGs’ residents, rent and cash are in DwellDesk (web app live, resident list locked), it has nothing true to say. Target: web app live 25 Jan, assistant build 26 Jan to 8 Mar.

| User | PG | Linked number | Can do |
| --- | --- | --- | --- |
| Owner | PG 1 | Owner’s own WhatsApp | Everything in the tool list |
| Warden | PG 1 | Warden’s own WhatsApp | Warden tools; no money totals, no approvals |
| Owner | PG 2 | Owner’s own WhatsApp | Everything in the tool list |
| Warden | PG 2 | Warden’s own WhatsApp | Warden tools; no money totals, no approvals |

**In the pilot:** today’s summary on request, who owes rent, bed status, find a resident, open complaints, cash with the warden; then record cash, approve or flag, update a complaint, create a joining link. English, Hindi and Hinglish text.

**Not in the pilot:** voice notes, scheduled morning messages (they need paid templates), Fill this bed messages, residents using the assistant, a second warden per PG, and everything that stays web-only (setup, ID photos, locking the list, removing people, exports).

## Free-limit budget

> **Changed 26 Dec 2026:** the free-tier limits below no longer apply. No reply caps, and paid
> templates are allowed. See `docs/specs/2026-12-26-whatsapp-paid-alerts/spec.md`.

WhatsApp costs ₹0 if the 4 users always message first and DwellDesk only replies. AI costs roughly ₹150–400 a month for all 4 users.

**WhatsApp (Meta rules from 1 Oct 2026):** the first 1,000 service replies a month per business number are free; templates are always paid. The pilot sends no templates and stops at 900 replies, split 450 per PG. That is about 7 replies a day per person. A confirm card and its “Done” message count as 2 replies.

**AI (Claude API, [pricing](https://platform.claude.com/docs/en/about-claude/pricing)):** Claude Haiku 5.5 costs $0.10 per million input tokens and $0.50 per million output tokens (prompts up to 100,000 tokens); Claude Sonnet 5.5 costs $2 and $10.

| Assumption | Value |
| --- | --- |
| Messages a month, 4 users | \~960 (8 a day each) |
| Tokens per message | \~12,000 in (2 model calls), \~400 out |
| Haiku cost per message | \~$0.0014 (about ₹0.12) |
| Share needing Sonnet (fallback) | \~10%, \~$0.028 each |
| **Monthly AI cost** | **\~$1.35 Haiku + \~$2.70 Sonnet ≈ ₹150–400** |

Rupee figures use about ₹88 to the dollar and are approximate. Prompt caching of the system prompt and tool list lowers them further. A hard cap of $10 a month on the API key stops any surprise bill.

**Other costs:** none new. The webhook runs in the existing Next.js app on Vercel and the agent in the existing worker; the new tables live in the same Supabase project.

## Tools for the pilot

Ten tools, each a thin wrapper over an existing `packages/core` function, run as the linked user so RLS applies. Read tools ship in weeks 3–4; write tools in week 5.

| Tool | Kind | Owner | Warden | Example message |
| --- | --- | --- | --- | --- |
| `get_summary` | Read | Yes | Yes, no totals | “hi”, “aaj ka kya hai” |
| `list_dues` | Read | Yes | Yes | “floor 2 pe kiska rent baaki hai” |
| `get_bed_status` | Read | Yes | Yes | “kitne bed khaali hain” |
| `find_resident` | Read | Yes | Yes | “Rahul ka room aur dues” |
| `list_complaints` | Read | Yes | Yes | “open complaints” |
| `list_cash_with_wardens` | Read | Yes | Own only | “Suresh ke paas kitna cash hai” |
| `record_cash` | Write, confirm | Yes | Yes | “Rahul se 6000 cash liya” |
| `approve_item` / `flag_item` | Write, confirm | Yes | No | “approve Rohan’s rate” |
| `update_complaint` | Write, confirm | Yes | Yes | “204 ka geyser theek ho gaya” |
| `create_joining_link` | Write, confirm | Yes | Yes | “101-B ke liye link banao” |

Anything else gets `open_on_web`: a short reply with a signed link to the right page in the web app.

## Build plan

One developer, six weeks after the web app goes live, starting from the starter kit (`dwelldesk-whatsapp-starter`). Meta setup runs in parallel from now and costs nothing.

*Chart: Read-only for 4 weeks before it can change anything (2-PG pilot timeline · 6 build weeks after the web app)*

The “Read-only live” and “Actions live” diamonds are the go-live gates from the checklist below; neither moves forward until its boxes are ticked.

| Week | Dates | Tasks | Done when |
| --- | --- | --- | --- |
| Now | 21 Dec to 25 Jan | Developer app, test number with the 4 users plus a founder; DwellDesk SIM; payment method and INR billing before 31 Dec; start business verification | A test message reaches all 4 phones |
| 1 | 26 Jan to 1 Feb | `wa_identities`, `wa_messages`, `wa_pending_actions` tables with RLS tests; Connect WhatsApp in web Settings (2 per PG); move the starter webhook into the app and the queue | All 4 numbers linked; unknown numbers get the fixed reply |
| 2 | 2 to 8 Feb | `packages/assistant`: Claude API call with tools, prompt, Hindi/Hinglish replies, 8-second budget, number fidelity check, free-reply counter per PG | Wrong numbers in test drafts are always blocked |
| 3 | 9 to 15 Feb | 6 read tools; collect 40 real questions from the 4 users; eval script | 38 of 40 right |
| 4 | 16 to 22 Feb | Read-only test run with the 4 users; daily review; fix and re-test | Read-only checklist ticked; live 22 Feb |
| 5 | 23 Feb to 1 Mar | 4 write tools, confirm cards, confirm handler, audit `channel = whatsapp`, kill switch | Actions checklist ticked; live 1 Mar |
| 6 | 2 to 8 Mar | Owners use actions; daily review; measures collected | Decision on 8 Mar |

## Safety rules

The pilot is small, but these rules stay exactly as in the full plan, because they are cheap to build now and expensive to add later.

- **Only 4 linked numbers.** Each number is linked once from the web app with a 10-minute code. Any other number gets one fixed reply a day and no data.
- **Access is checked on every message** from DwellDesk memberships. A warden removed on the web loses WhatsApp access on the next message.
- **Nothing changes without a Confirm tap.** Write tools only create a pending action; the button tap runs the core function with no AI involved, once, within 15 minutes.
- **Every number in a reply comes from a tool result.** A reply with an amount, count or room that no tool returned is blocked and replaced by a plain template answer.
- **No ID photos, phone numbers of residents or family contacts** go to WhatsApp or to the AI.
- **Audit:** every WhatsApp action is logged with `channel = whatsapp`, so the owner sees it on the web like any other change.
- **Kill switch:** one setting pauses the assistant for a PG; the web app keeps working.

## Go-live checklist and testing

Each stage opens only when its checklist is fully ticked.

**Before read-only goes live (end of week 4)**

- [ ] 40 real questions collected from the 4 users, in their own words, with the expected answer from the database
- [ ] Correct tool chosen in at least 38 of 40
- [ ] Zero wrong numbers sent (fidelity check tested with deliberately wrong drafts)
- [ ] Warden asking for money totals or another PG’s data gets refused in every test
- [ ] Unknown number gets the fixed reply and nothing else
- [ ] Free-limit counter tested: replies stop at 450 for a PG and move to the web

**Before actions go live (end of week 5)**

- [ ] Each write tool gives the same result and audit row as the same action on the web
- [ ] Double tap, expired card and removed-user cases tested end to end
- [ ] Typed “yes” or “ha” does not confirm anything
- [ ] Owner of each PG has tried every action once with someone from the team beside them

**During the pilot:** someone from the team reads every conversation and tool call daily for the first 2 weeks, and weekly after that. Every mistake becomes a new test case.

## Success measures and the decision

At the end of the pilot (8 Mar), decide whether the assistant becomes part of the paid plans, using these numbers from the logs and two short calls with the owners.

| Measure | Good sign |
| --- | --- |
| Days a week each owner uses it | 4 or more |
| Share of cash entries and approvals done from WhatsApp | Over 50% |
| Wrong numbers sent | 0 |
| Questions answered without sending the user to the web | Over 80% |
| Monthly free replies used per PG | Under 450 (else plan for paid replies) |
| Owner’s answer to “Would you pay ₹X more a month for this?” | Yes from both |

**If it works:** add voice notes and scheduled morning messages (paid templates), and roll out to new PGs with a per-PG reply budget. **If it doesn’t:** keep the WhatsApp alerts with buttons and drop the chat assistant.

## Open questions

- [ ] Which 2 PGs, and are both owners happy to use their own WhatsApp number?
- [ ] Data in India: can the AI be called from an India-region endpoint? If not, get a written OK from a lawyer, and keep resident data sent to the AI to first name, room and amounts.
- [ ] Does each owner want a morning summary badly enough to pay for templates later?
- [ ] Pilot on Meta’s test number first (5 numbers: the 4 users plus one founder), or go straight to DwellDesk’s own number?
- [ ] Who on the team reviews conversations daily for the first 2 weeks?
