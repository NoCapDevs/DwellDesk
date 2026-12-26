# WhatsApp: setup

For roadmap 1.15 and 1.23. Specs: `docs/specs/2026-12-20-whatsapp-assistant/spec.md`,
`docs/specs/2026-12-26-whatsapp-paid-alerts/spec.md`.

**Cost.** There are no monthly caps in DwellDesk. Meta bills the WhatsApp account per message:
about ₹0.115 + GST for a utility template or a reply in India, with the first 1,000 replies a
month free (third-party rate pages, Dec 2026; check Meta's own rate card before budgeting).
Secrets go only into Vercel and Supabase, never into the repo or chat.

## 1. Meta (owner)

1. developers.facebook.com → register → **Create app**, type **Business** → add **WhatsApp**.
2. **API Setup**: Meta gives a free test number. Under **To**, add the 4 pilot numbers (2 owners,
   2 wardens) and one founder, and verify each.
3. Permanent token: **Business settings › System users › Add** (admin) → assign the app and
   the WhatsApp account → **Generate token** with `whatsapp_business_messaging` and
   `whatsapp_business_management`. (The API Setup token expires within a day.)
4. Note the **Phone number ID** and **WhatsApp Business Account ID** (API Setup), and the **App secret** (App settings › Basic).
5. The real number: a new SIM only for DwellDesk (not used in the WhatsApp app), added under
   **API Setup › Add phone number** with a two-step PIN.
6. **WhatsApp Manager › Billing**: add a payment method, currency **INR** (Indian accounts must
   switch by 31 Dec 2026). Without it Meta won't send templates.
7. **Business settings › Security Centre**: start business verification (company documents).
   Until it is approved Meta limits how many people a day you can message first.

## 2. The webhook key (per Supabase project)

Make a long random value (at least 32 characters), then in the Supabase SQL editor of that
project:

```sql
select vault.create_secret('<the key>', 'wa_webhook_key', 'WhatsApp webhook key');
```

The same value goes into Vercel as `WA_WEBHOOK_KEY` for the matching environment.

### The scheduler's address and key

Supabase checks every minute for messages or alerts still waiting, and wakes the web app if there
are any. Make a **different** long random value for its key (at least 32 characters):

```sql
select vault.create_secret('https://<site>/api/wa/work', 'wa_work_url', 'WhatsApp work address');
select vault.create_secret('<the second key>', 'wa_work_key', 'WhatsApp work key');
```

On staging add `?x-vercel-protection-bypass=<bypass secret>` to the address. The second key goes
into Vercel as `WA_WORK_KEY`. Without these, messages are still answered straight away, but nothing
that failed is tried again, and no automatic messages or emails go.

## 3. Vercel environment variables (server only)

| Name | Value |
|---|---|
| `WA_APP_SECRET` | App secret from step 1.4 |
| `WA_VERIFY_TOKEN` | Any long random string you choose |
| `WA_WEBHOOK_KEY` | The key from step 2 |
| `WA_WORK_KEY` | The second key from step 2 |
| `WA_SEND_MODE` | `graph` (`log` only prints replies; refused in production) |
| `WA_PHONE_NUMBER_ID` | From step 1.4 |
| `WA_ACCESS_TOKEN` | System-user token from step 1.3 |
| `WA_GRAPH_VERSION` | `v25.0` |
| `WA_BUSINESS_NUMBER` | The DwellDesk number, country code first, no + (shown on the Connect page) |

**Emails, for when WhatsApp can't deliver.** Use a different mailbox from the one that sends sign-in codes.
With Gmail: turn on 2-step verification, then make an **App password** for it.

| Name | Value |
|---|---|
| `EMAIL_HOST` | `smtp.gmail.com` |
| `EMAIL_USER` | The mailbox's address |
| `EMAIL_PASSWORD` | The app password, not the account's own |
| `EMAIL_FROM` | `DwellDesk <the same address>` |

Until these are set, WhatsApp tries every hour instead. At most 300 emails go out a day.

Redeploy after changing them.

## 4. Connect Meta to the webhook

WhatsApp › **Configuration › Webhook**: URL `https://<site>/api/wa/webhook`, verify token =
`WA_VERIFY_TOKEN`, subscribe to **messages**. Staging is behind Vercel Deployment Protection:
add `?x-vercel-protection-bypass=<bypass secret>` to the URL, as for the SMS hook.

## 5. Submit the message templates

> **Settle the final web address first.** Meta fixes the address in every View button. Moving to another
> domain later means submitting the templates again under new names.

Meta must approve each template before DwellDesk can send it. The ten are in
`apps/web/lib/wa/templates.ts`, with their buttons. In PowerShell, in `apps/web`, first look at them:

```powershell
node scripts/wa-templates.mjs https://<the final address>
```

Check that each View button starts with that address and ends in `/w/{{1}}`. Then set `$env:WA_BUSINESS_ACCOUNT_ID` and `$env:WA_ACCESS_TOKEN` in that window and run the same
command with `--submit`. Status shows in **WhatsApp Manager › Message templates**. Until a template
is approved its alerts (Meta error 132001) are emailed (section 3), or without a mailbox tried again every hour, and show on the person's home page.

## 6. Switch WhatsApp on for a PG (the team, SQL editor)

Each PG has three switches, all off to begin with. Turn on one or more:

```sql
update public.property_settings
set whatsapp_assistant = true,   -- answers
    whatsapp_actions   = true,   -- record cash, approve, mark fixed (needs answers)
    whatsapp_messages  = true    -- automatic messages
where property_id = '<pg id>';
```

Set any of them back to `false` to pause that part; it counts from the next message. For all PGs at once:

```sql
update public.wa_settings set messages_on = false;    -- no automatic messages
update public.wa_settings set assistant_on = false;   -- everything paused
update public.wa_settings set people_limit = 2000;    -- when Meta raises the daily limit from 250
```

Then the owner opens
**Account › WhatsApp** in DwellDesk, taps **Connect WhatsApp**, sends the code from their phone, and
chooses one warden there. That warden then connects from their own WhatsApp page.

Founders can do all of this except the limit on their page, `/founders`, and see what failed there.

### Adding a founder

They sign in to DwellDesk once with their email. Then, in the SQL editor:

```sql
insert into public.founders (user_id)
select id from auth.users where email = '<their email>';
```

They open `/founders`. To remove them: `delete from public.founders where user_id = '<id>';`.
What they open and change is kept in `founder_log`.

### Emails to founders when something is wrong

Checked every minute, at any hour. Each kind is sent at most once an hour, to every founder, from the
mailbox in section 3. The limits are in `wa_settings`:

| Setting | Starts at | Email when |
|---|---|---|
| `warn_failures` | 5 | This many messages failed in 15 minutes |
| `warn_wait_minutes` | 2 | A message has waited longer for its reply |
| `warn_typed` | 200 | A PG typed more messages than this today |
| `warn_per_resident` | 5 | A PG got more automatic messages than this for each resident today |

`messages_a_minute` (20) is the most one person gets answers to. To change one:
`update public.wa_settings set warn_typed = 300 where id;`

The web app sends these emails, so it can't report that it is down itself. The log also has each one, as
`wa.warning`.

## 7. Is it working?

Every message is a row in `wa_messages`: `queued` → `sent` → `delivered` → `read`. An alert that fails
goes back to `queued` with Meta's error code; `unclear` means Meta didn't answer, `skipped` that it
was dealt with first, `emailed` that an email went instead. Alerts go out from 9 am to 8 pm India time. In the SQL editor:

```sql
select created_at, kind, template, send_status, error
from public.wa_messages where direction = 'out' order by created_at desc limit 20;
```

Incoming messages go `waiting` → `working` → `done`, or `failed`. Anything here for more than a few
minutes means the scheduler isn't reaching the web app:

```sql
select created_at, work_status, attempts, next_try_at, error
from public.wa_messages where work_status in ('waiting', 'working', 'failed') order by seq desc limit 20;

-- What the web app answered: 202 is right, 403 a wrong key, 500 a missing setting.
select created, status_code, error_msg from net._http_response order by created desc limit 10;
```

**Check once with the test number:** that Meta returns our own message id. Send yourself an alert,
then look at the webhook body in Meta's app dashboard: the status should contain
`biz_opaque_callback_data`. If it doesn't, alerts still work, but an unclear one may arrive twice.
