# WhatsApp: setup

How to connect DwellDesk to Meta's WhatsApp. **Do it twice:** first for staging with Meta's free test number, later for
production with DwellDesk's own number. [Going live](whatsapp-release.md) says when, and has the daily checks and the
way back. Meta's pages were last read on 26 December 2026.

**Two setups that share nothing**

| | Staging | Production |
|---|---|---|
| Meta app | `DwellDesk staging` | `DwellDesk` |
| Number | Meta's test number | A new SIM, never used in WhatsApp |
| Payment method | Not needed | Needed, in INR |
| Vercel variables under | **Preview** | **Production** |
| Supabase project | `DwellDesk-staging` | `DwellDesk-prod` |

**Keys** go only into Vercel and Supabase, never into the repo, a chat or an email.

**Cost.** DwellDesk sets no monthly limit. Meta charges for each message, and since October 2026 for replies too, after
the first 1,000 a month. Without a payment method nothing goes out after those
([Meta's prices](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)). Other companies'
pages say ₹0.12 to ₹0.15 + GST each in India. Download Meta's own rate card from that page before budgeting.

## 1. Meta (a founder)

**For both**

1. [developers.facebook.com](https://developers.facebook.com) → register → **Create app** → the **WhatsApp** use case.
2. **App settings › Basic.** Note the **App secret**. Fill in the icon, the privacy policy's address and the data
   deletion address. A page with instructions is enough for the last one.

   > **DwellDesk has no public privacy page yet.** It needs the lawyer's text, the business's name and a contact
   > address. The app can't be published without it.
3. **Publish** the app. Until then
   [some messages aren't passed on to us](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview).
4. **WhatsApp › API Setup.** Note the **Phone number ID** and the **WhatsApp Business Account ID**.
5. **The access token.** Business settings › **System users › Add** (admin) → give it the app and the WhatsApp account
   → **Generate token** with `whatsapp_business_messaging` and `whatsapp_business_management`. Choose no expiry if Meta
   offers it. Otherwise put the last day in your calendar: after it, nothing is sent. The token shown under API Setup
   lasts less than a day.

**Staging only**

6. **API Setup › To:** add the phones that will test, and verify each. Meta allows only a few.

**Production only**

7. **Choose INR when the WhatsApp account is made.** It
   [can't be changed later](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/change-billing-currency),
   and Indian accounts on another currency stop sending on 1 January 2027. Then add a payment method.
8. **WhatsApp Manager › Phone numbers › Add.** Name it `DwellDesk`, and verify it with the code Meta sends.
9. **Register the number.** Meta has
   [no button for this](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/registration).
   In PowerShell, after [typing in the token](#typing-in-the-token). The 6-digit PIN you choose belongs in your
   password manager:

   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://graph.facebook.com/v25.0/$env:WA_PHONE_NUMBER_ID/register" -Headers @{ Authorization = "Bearer $env:WA_ACCESS_TOKEN" } -ContentType 'application/json' -Body (@{ messaging_product = 'whatsapp'; pin = (Read-Host 'A new 6-digit PIN') } | ConvertTo-Json)
   ```

10. **Business settings › Security Centre:** start business verification, with the company's documents. Until it is
    approved, we can message 250 people a day.

### Typing in the token

Three steps in this guide need it in a PowerShell window. Run these once, one at a time. The values stay in that window
only, and aren't kept in its history:

```powershell
$env:WA_ACCESS_TOKEN = Read-Host 'Access token'
```

```powershell
$env:WA_PHONE_NUMBER_ID = Read-Host 'Phone number ID'
```

```powershell
$env:WA_BUSINESS_ACCOUNT_ID = Read-Host 'WhatsApp Business Account ID'
```

## 2. Supabase

Make **two different** long random values, at least 32 characters each. In that project's SQL editor:

```sql
select vault.create_secret('<the first key>', 'wa_webhook_key', 'WhatsApp webhook key');
select vault.create_secret('<the second key>', 'wa_work_key', 'WhatsApp work key');
select vault.create_secret('https://<site>/api/wa/work', 'wa_work_url', 'WhatsApp work address');
```

Supabase looks every minute for messages that are waiting, and wakes the web app at that address. Without it, new
messages are still answered, but nothing that failed is tried again, and no automatic messages or emails go.

**On staging** add `?x-vercel-protection-bypass=<bypass secret>` to the address.

To change one later, run this with its name, and put the same key in Vercel:

```sql
select vault.update_secret(id, '<the new value>') from vault.secrets where name = 'wa_work_key';
```

## 3. Vercel: environment variables

Mark them **Sensitive**. **Redeploy** after changing any.

| Name | Value |
|---|---|
| `WA_APP_SECRET` | The app secret, from step 1.2 |
| `WA_VERIFY_TOKEN` | Any long random text you choose |
| `WA_WEBHOOK_KEY` | The first key from step 2 |
| `WA_WORK_KEY` | The second key from step 2 |
| `WA_SEND_MODE` | `graph` (`log` only prints replies, and production refuses it) |
| `WA_PHONE_NUMBER_ID` | From step 1.4 |
| `WA_ACCESS_TOKEN` | From step 1.5 |
| `WA_GRAPH_VERSION` | `v25.0` ([works until July 2028](https://developers.facebook.com/docs/graph-api/changelog/versions)) |
| `WA_BUSINESS_NUMBER` | The WhatsApp number, country code first, no `+` or spaces |

**Emails, for when WhatsApp can't deliver.** Use a different mailbox from the one that sends sign-in codes. With Gmail:
turn on 2-step verification, then make an **App password**.

| Name | Value |
|---|---|
| `EMAIL_HOST` | `smtp.gmail.com` |
| `EMAIL_USER` | The mailbox's address |
| `EMAIL_PASSWORD` | The app password, not the account's own |
| `EMAIL_FROM` | `DwellDesk <the same address>` |

Without these, WhatsApp tries every hour instead, and founders get no emails. At most 300 go out a day.

## 4. Connect Meta to DwellDesk

1. In the Meta app, **WhatsApp › Configuration › Webhook**: the address `https://<site>/api/wa/webhook`, and
   `WA_VERIFY_TOKEN` as the verify token. Subscribe to **messages**. On staging add the same
   `?x-vercel-protection-bypass=…`.
2. Tell Meta to send this account's messages to the app, in PowerShell after [typing in the token](#typing-in-the-token).
   It answers `success : True`, and doing it twice does no harm:

   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://graph.facebook.com/v25.0/$env:WA_BUSINESS_ACCOUNT_ID/subscribed_apps" -Headers @{ Authorization = "Bearer $env:WA_ACCESS_TOKEN" }
   ```

3. **Add yourself as a founder** (section 6). On `/founders` › **PGs**, switch on **Answers** for a PG of your own.
4. In DwellDesk, connect your phone: the person button › **WhatsApp**. Then type `hi`.

**Check once:** Meta sends back our own message number. Send yourself an alert, then look at the webhook in Meta's app
dashboard: the status should contain `biz_opaque_callback_data`. Without it alerts still work, but one that Meta didn't
confirm may arrive twice.

## 5. The sixteen message templates

> **Settle the final web address first.** Meta fixes the address in every View button. After moving to another domain,
> all sixteen need Meta's approval again.

Meta approves each one before DwellDesk can send it, usually within a day. They are in
[templates.ts](../../apps/web/lib/wa/templates.ts). In PowerShell, in `apps/web`, look at them first. Each View button
should start with your address and end in `/w/{{1}}`:

```powershell
node scripts/wa-templates.mjs https://<the final address>
```

Then send them, after [typing in the token](#typing-in-the-token) in the same window:

```powershell
node scripts/wa-templates.mjs https://<the final address> --submit
```

Their state shows in **WhatsApp Manager › Message templates**. Until one is approved (error 132001), its message goes by
email. Without a mailbox it is tried every hour, and shows on the person's home page.

## 6. Founders

### Adding a founder

They sign in to DwellDesk once with their email. Then, in the SQL editor:

```sql
insert into public.founders (user_id)
select id from auth.users where email = '<their email>';
```

They open `/founders`. To remove them: `delete from public.founders where user_id = '<id>';`. What they open and change
is kept in `founder_log`.

### Emails when something is wrong

Checked every minute, at any hour. Each kind goes at most once an hour, to every founder, from the mailbox in step 3.

| Setting in `wa_settings` | Starts at | Email when |
|---|---|---|
| `warn_failures` | 5 | This many messages failed in 15 minutes |
| `warn_wait_minutes` | 2 | A message has waited longer for its reply |
| `warn_typed` | 200 | A PG typed more messages than this today |
| `warn_per_resident` | 5 | A PG got more automatic messages than this for each resident today |

To change one: `update public.wa_settings set warn_typed = 300 where id;`. An email also goes when WhatsApp and the
website show different figures, checked every morning at 6. The web app sends these, so it can't report that it is down
itself.

## 7. Switching it on

All on `/founders`. Every PG starts with everything off, and a change counts from the next message.

| Where | Switch | What it does |
|---|---|---|
| **PGs** | Answers | Replies to questions |
| **PGs** | Actions | Record cash, approve new residents, mark fixed. Needs Answers |
| **PGs** | Automatic messages | The nine messages we send first |
| **Switches** | All automatic messages | Stops them for every PG |
| **Switches** | The whole assistant | Stops everything, for every PG |

Two limits are only in the SQL editor:

```sql
update public.wa_settings set people_limit = 2000 where id;     -- when Meta raises the 250 people a day
update public.wa_settings set messages_a_minute = 30 where id;  -- answers for one person; starts at 20
```

## 8. Is it working?

`/founders` shows what waits, what failed and why. For more detail, in the SQL editor:

```sql
-- Sent messages: queued → sent → delivered → read. "unclear": Meta didn't answer. "skipped": dealt with first.
-- "emailed": an email went instead. Automatic ones go from 9 am to 8 pm.
select created_at, kind, template, send_status, error
from public.wa_messages where direction = 'out' order by created_at desc limit 20;

-- Received messages: waiting → working → done, or failed. Anything here for minutes: the next query says why.
select created_at, work_status, attempts, next_try_at, error
from public.wa_messages where work_status in ('waiting', 'working', 'failed') order by seq desc limit 20;

-- What the web app answered when Supabase woke it: 202 is right, 403 a wrong key, 500 a missing variable.
select created, status_code, error_msg from net._http_response order by created desc limit 10;
```
