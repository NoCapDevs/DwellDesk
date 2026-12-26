# WhatsApp assistant, task 7: menu, buttons and Change PG

**Status: approved and built 26 Dec 2026. Not yet looked at on real phones.**
Plan: [`docs/specs/dwelldesk-whatsapp-assistant.md`](../dwelldesk-whatsapp-assistant.md), task 7.

## Goal

People can tap instead of typing, and someone with several PGs can switch between them.
**Done when** an owner with 2 PGs always sees the right PG's name.

## Three decisions

**1. The menu is one tap away on every reply.** Each reply has a **Menu** button that opens the list
straight away. The other way, a Menu button that sends a second message with the list, costs an extra
tap and an extra message each time.

**2. An old button belongs to the PG it was sent for.** An owner asks about Sunrise, switches to Powai,
then scrolls up and taps a button on the Sunrise reply. They get the Sunrise answer, and Sunrise becomes
their current PG again. So what they type next is always about the PG named in the newest reply. The
alternative, answering for Powai, would show another PG's figures under a Sunrise button.

**3. Record cash, Approvals and Complaint fixed join the menu when they work** (task 9). Until then they
aren't in it, following our rule "hide, don't lock". Typing them still gives the link to the web.

## The menu

| Item | Owner | Warden | What a tap does |
|---|---|---|---|
| Today | Yes | Yes | The answer |
| Rent due | Yes | Yes, no total | The answer |
| Empty beds | Yes | Yes | The answer |
| Find resident | Yes | Yes | "Type a name or room, like `rahul` or `204`" |
| Complaints | Yes | Yes | The answer |
| Cash with warden | Yes | As "Your cash" | The answer |
| Change PG | With 2 or more PGs | With 2 or more PGs | The list of their PGs |

- Typing `menu` or `help` also shows it. `hi` still shows Today, as in the plan.
- Someone can be the owner of one PG and the warden of another. The menu follows their role in the
  current PG.
- WhatsApp allows 10 items in a list. With the three actions an owner's menu has exactly 10, so nothing
  more can be added later without removing something.

## Choices become buttons

| Situation | Reply |
|---|---|
| Two or three things fit | A button for each: **Rahul V · 204**, **Rahul M · 311** |
| Four to ten fit | A list |
| More than ten fit | The first ten, and "or type the full name" |
| A name one letter off | "Did you mean this?" with one button |
| Not understood, or a voice note | "I didn't get that. Pick one from the menu, or type a name or room", with the menu |

A button allows 20 characters and a list line 24, so long names are shortened. The room is never cut
off. If two would look the same, a list is used, with the full details under each line.

Typing still works everywhere.

## Change PG

- **First time:** someone with 2 or more PGs is asked "Which PG?" when they connect. Nothing is answered
  until they choose, and typing a question shows the choice again. After choosing they ask their question.
- **Later:** the choice is remembered until they change it, from the menu or by typing `change pg` or
  `pg badlo`.
- **After choosing:** "You're now on *Powai PG*", with the menu.
- **STOP and START** work even before a PG is chosen.
- **With one PG** there is no question and no Change PG item.
- Only PGs where they are the owner or the chosen warden, and where WhatsApp is on, are listed.
- Each line shows the PG's name, with its full name, area and city underneath. With more than 10 PGs,
  the last line is "More PGs".
- **If the current PG goes away** (they were removed, or it was switched off): with one PG left, that one
  is used. With several left, they are asked. Today it moves to another PG without asking.

## How the right PG is guaranteed

- **The switch happens as the message is received**, in the same step that saves it and one message at a
  time for each phone. A question sent a second after tapping "Powai" can't be saved under Sunrise.
- **Each message keeps the PG it was saved under.** Switching doesn't change questions already waiting.
- **Every button carries its PG's id.** The database checks that the sender still has their place there.
  If not, no figures are sent: "This button no longer works", or the usual reply for unknown numbers if
  they have no PG left.
- A button carries ids and room numbers only, never a name, phone number or amount. A made-up id gives nothing, because
  access is checked every time.
- WhatsApp itself can deliver two quick messages in the wrong order. We can't prevent that, and it is why
  every reply starts with the PG's name.

## How it works

- `packages/assistant/src/menu.ts`: pure code for the menu, the choices, the PG list, shortening and
  button ids. The matcher learns the new ids and the words for the menu and Change PG.
- The sender learns to send buttons and lists. Replies are still sent once, with the same retries.
- **A new migration** changes the function that saves incoming messages: it reads the PG from a button,
  makes the switch, and reports "choose a PG" when there is no current one. A small function returns the
  sender's PGs for the list. No new tables.
- Only a reply's text is kept, as now, not its buttons. It is cleared after 90 days.

**Meta's limits**

| | Buttons | List |
|---|---|---|
| How many | 3 | 10 lines in all |
| Text on each | 20 characters | 24, plus 72 underneath |
| Message text | 1,024 characters | 4,096 on the list page, 1,024 on the general page |

Meta's two pages disagree about the message text in a list, so we use the lower number. A longer reply
is sent as plain text ending "Type `menu` for more". It is never cut short.

Sources: [reply buttons](https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages/),
[lists](https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages/),
[messages](https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages/).

## Tests

- **Database:** a switch and a question in the same delivery; a question already waiting when the PG
  changes; an old button after a switch; a button for a PG they were removed from, one that is switched
  off, someone else's PG and a made-up id; no current PG with one or several left.
- **Unit:** every menu for each role; every button and list within Meta's limits, for any name (random
  tests); two people or PGs whose shortened names match; 1, 3, 4, 10 and 11 choices; 10 and 11 PGs; a
  reply over 1,024 characters.
- **End to end, the "done when":** an owner with 2 PGs connects, chooses, asks, switches, asks again and
  taps an old button. Each reply's name and figures must match that PG on the web. Two Rahuls always give
  a choice. A removed warden who taps an old button gets no figures.
- **On a real phone, once Meta's test number works:** how the menu, buttons, bold text and links look on
  Android and iPhone. This can't be checked on our computers.

## Not in task 7

Confirm and Cancel, and the 15-minute limit on them (task 8); the three actions (task 9); buttons on
automatic messages (task 10); the limit of 20 messages a minute (proposed for task 13).
