# Your to-do list

Everything that waits for you, in the order that unblocks the most. Written 27 December 2026. The pilot is planned for
25 January 2027. If something is already done, tick it and go on.

**Passwords, keys and tokens** go only into Supabase, Vercel or your password manager. Never into a chat, an email or
GitHub.

| | What | Your time | Unblocks |
|---|---|---|---|
| **Now** | 1. Try staging on your phone | 30 minutes | The next update of the live site |
| **Now** | 2. Send the lawyer the questions | 15 minutes, then waiting | The live site, WhatsApp |
| **Now** | 3. Start Meta business verification | 1 hour, then up to weeks | WhatsApp for real PGs |
| **Now** | 4. Decide three things | 15 minutes | Automatic bills, the web address |
| **This week** | 5. Paid plans and the domain | 1 hour | The live site |
| **This week** | 6. WhatsApp on staging | 1 to 2 hours | Trying WhatsApp |
| **This week** | 7. Collect 100 real messages | A few days, on the side | WhatsApp understanding people |
| **When 1, 2 and 5 are done** | 8. Update the live site | 30 minutes, with Claude | Everything after |
| **After 8** | 9. WhatsApp for real PGs | 2 hours, then waiting | The trial |
| **Before the pilot** | 10. Trial PGs, support, monitoring | A few days | The pilot |

## 1. Try staging on your phone

Staging has no PGs or residents in it, so you start fresh. Use made-up names and a photo that isn't a real ID.

- [ ] Open `https://dwelldesk-staging.vercel.app`. Vercel asks you to log in first: staging is closed to
      others. Use the account that owns the project, on every phone or private window you test with.
- [ ] **Create an account › I own or run a PG** → your email → enter the 6-digit code. Go through the setup steps until
      **Go live**.
- [ ] **Rooms** → tap an empty bed → **Create joining link**. Open the link on another phone, or in a private window
      with another email, and join.
- [ ] As the owner: approve the new resident from **Home**.
- [ ] **Rent** → **Create bills** → open the resident's page on another phone → send any picture as the
      screenshot. As the owner, open it on **Rent**, **Approve**, and open the receipt.
- [ ] **Staff** → add a warden with a third email. Sign in as them: they see rent one by one, never a total.

**If something is wrong:** send Claude a screenshot, and say what you tapped.

**If the email has a link instead of a code:** [manual checklist, section C](../setup/manual-checklist.md#c-sign-in-by-email-code-do-on-staging-then-repeat-on-prod).

## 2. Send the lawyer the questions

- [ ] Send the text below, with the wording from
      [privacy-notice.ts](../../apps/web/lib/privacy-notice.ts): the lines under `PRIVACY_NOTICE` and `WHATSAPP_BOX`.

> We make DwellDesk, a web app for PG owners. Residents enter their name, mobile number, email and one photo of an ID.
> We keep the type of ID and the photo, never the number. They also send a screenshot of each online payment, which can
> show bank details. Only the owner can open these, and each time is recorded.
>
> 1. Please correct the attached privacy notice. It has new lines about WhatsApp and payment screenshots.
> 2. Is 180 days after leaving right for keeping the ID photo and the payment screenshots?
> 3. When a resident withdraws consent, what must be deleted and what must be kept? Rent records are accounts.
> 4. Please write a public privacy page for our website, and say how someone asks us to delete their data.
> 5. We need data processing terms between us and each PG owner.
> 6. Sign-in codes are emailed through Gmail, whose servers are outside India. Is that acceptable?

- [ ] Give Claude the answers, the text for the public page, the business's legal name and a contact address.
      Claude builds the page.

**Question 1 comes before the live site is updated** (8). **Question 4 comes before Meta lets the app go live** (6).

## 3. Start Meta business verification

It takes the longest, so start now, even though it is needed only for real PGs.

- [ ] Have ready: the company's registration or GST certificate, and a bill or bank statement with the same name and
      address.
- [ ] [business.facebook.com](https://business.facebook.com) → make a business account in the company's exact legal
      name.
- [ ] **Business settings › Security Centre › Start verification.** If the button isn't there yet, it appears after the
      WhatsApp app is made (6).
- [ ] When you make the WhatsApp account, choose **INR**. It can't be changed later, and Indian accounts in another
      currency stop sending on 1 January 2027.
- [ ] Buy a new SIM that was never used in WhatsApp. Keep it for DwellDesk only.

## 4. Decide three things

Tell Claude each answer in a sentence.

- [ ] **The web address** of the live site. Meta's sixteen message templates contain it, and changing it later means
      getting all sixteen approved again.
- [ ] **Where the background worker runs.** It makes bills, deletes old ID photos and makes PDF receipts by itself.
      Until then owners press the buttons. It needs a small server in India, for example AWS or Google Cloud in Mumbai.
      Ask Claude for a comparison if you have no preference.
- [ ] **How residents sign in at launch:** email codes, which work today, or SMS. SMS needs a DLT registration and an
      SMS provider, so email is the quicker start.

## 5. Paid plans and the domain

- [ ] **Supabase:** Organisation › Billing → **Pro**. The free plan has no backups and pauses projects that aren't used.
- [ ] The day after: `DwellDesk-prod` › Database › **Backups** shows one.
- [ ] **Vercel:** Settings › Billing → **Pro**. The free plan isn't for businesses.
- [ ] **Domain:** buy it. Vercel › the project › Settings › **Domains** → add it for Production, and copy the DNS
      records shown there to where you bought it.
- [ ] Supabase `DwellDesk-prod` › Authentication › **URL Configuration** → Site URL = the new address.
- [ ] Sign-in emails on production: [manual checklist, section C](../setup/manual-checklist.md#c-sign-in-by-email-code-do-on-staging-then-repeat-on-prod),
      for `DwellDesk-prod`.
- [ ] If you like: make the GitHub repository private, after Vercel is on Pro. Then check that a push still deploys.

## 6. WhatsApp on staging

Follow [WhatsApp setup](../setup/whatsapp.md), sections 1 to 4, only what is marked for staging. In short:

- [ ] **Meta:** make the app `DwellDesk staging` with the free test number, and add your phone as a tester.
- [ ] **Supabase staging:** save the two keys and the address (section 2).
- [ ] **Vercel, under Preview:** the `WA_…` settings (section 3). Then redeploy.
- [ ] **A second Gmail** for alert emails, not the one that sends sign-in codes: 2-step verification on, make an app
      password, and fill in the `EMAIL_…` settings.
- [ ] **Meta:** connect the webhook (section 4).
- [ ] **Add yourself as a founder** (section 6). Open `/founders` and switch **Answers** on for your test PG.
- [ ] In DwellDesk: the person button › **WhatsApp** › connect your phone. Send `hi`.

Meta wants the privacy page's address before the app can go live. You can make the app before that. Stuck? Tell Claude
the step and the message on the screen, without any keys.

## 7. Collect 100 real messages

- [ ] Ask three or four owners and wardens: "What would you type to ask who hasn't paid? To say someone paid cash? To
      ask which beds are empty?" Write down their exact words, in any language and with spelling mistakes.
- [ ] Change the names and leave out phone numbers.
- [ ] Give Claude the list. It tests them all, and adds the words that aren't understood.
- [ ] After step 6, let three owners connect their phone without help. It should take under a minute. They can't open
      staging by themselves, so sit beside them and log in to Vercel for them, on a phone of yours.

## 8. Update the live site

**Only when** staging looked right (1), the lawyer has read the notice (2) and production has a backup from today (5).

- [ ] Choose a quiet hour, such as after 9 pm.
- [ ] Tell Claude: "Push to production". Claude updates the database, checks that no figure changed, asks you once
      more, and then updates the site.
- [ ] On your phone, as the owner: Home, Rent, New residents. As a warden: Home, Cash, Rent.

What people will notice, and the way back: [WhatsApp: going live](../setup/whatsapp-release.md). WhatsApp stays off for
every PG.

## 9. WhatsApp for real PGs

- [ ] Do step 6 again for production, with the new SIM, **INR** and a payment method
      ([WhatsApp setup](../setup/whatsapp.md)).
- [ ] Send the sixteen templates to Meta (section 5 there). Usually approved within a day.
- [ ] Choose three trial owners: one with a warden, one without, one with two PGs. Together under 200 residents.
- [ ] Visit each one with the [founder's guide](founder-first-visit.md), and leave them the
      [one-page guide](whatsapp-owner-warden.pdf).

## 10. Before the pilot

- [ ] Each owner's list of residents: room, bed, name, phone, joining date, rent, deposit, what they owe today.
- [ ] A phone number or chat where owners and wardens can ask for help.
- [ ] An uptime monitor on the live address, and a [Sentry](https://sentry.io) account. Tell Claude when both exist.
- [ ] A backup restored once on staging, together with Claude.
- [ ] Two timings with a real person: a resident joins in under 3 minutes on a cheap phone, and a 30-bed PG is set up
      in under 10.

The long version, with every setting: [manual checklist](../setup/manual-checklist.md).
