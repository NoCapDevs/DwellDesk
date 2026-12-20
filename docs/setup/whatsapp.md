# WhatsApp assistant: setup (pilot, ₹0)

For roadmap 1.23. Spec: `docs/specs/2026-12-20-whatsapp-assistant/spec.md`.
Secrets go only into Vercel and Supabase, never into the repo or chat.

## 1. Meta (owner, in parallel; free)

1. developers.facebook.com → register → **Create app**, type **Business** → add **WhatsApp**.
2. **API Setup**: Meta gives a free test number. Under **To**, add the 4 pilot numbers (2 owners,
   2 wardens) and one founder, and verify each.
3. Permanent token: **Business settings › System users › Add** (admin) → assign the app and
   the WhatsApp account → **Generate token** with `whatsapp_business_messaging` and
   `whatsapp_business_management`. (The API Setup token expires within a day.)
4. Note the **Phone number ID** (API Setup) and the **App secret** (App settings › Basic).
5. Later, for the real number: a new SIM only for DwellDesk, two-step PIN, a payment method
   with billing in **INR before 31 Dec 2026**, and business verification. The pilot sends no
   templates, so it stays inside the free 1,000 replies a month.

## 2. The webhook key (per Supabase project)

Make a long random value (at least 32 characters), then in the Supabase SQL editor of that
project:

```sql
select vault.create_secret('<the key>', 'wa_webhook_key', 'WhatsApp webhook key');
```

The same value goes into Vercel as `WA_WEBHOOK_KEY` for the matching environment.

## 3. Vercel environment variables (server only)

| Name | Value |
|---|---|
| `WA_APP_SECRET` | App secret from step 1.4 |
| `WA_VERIFY_TOKEN` | Any long random string you choose |
| `WA_WEBHOOK_KEY` | The key from step 2 |
| `WA_SEND_MODE` | `graph` (`log` only prints replies; refused in production) |
| `WA_PHONE_NUMBER_ID` | From step 1.4 |
| `WA_ACCESS_TOKEN` | System-user token from step 1.3 |
| `WA_GRAPH_VERSION` | `v25.0` |
| `WA_BUSINESS_NUMBER` | The DwellDesk number, country code first, no + (shown on the Connect page) |

Redeploy after changing them.

## 4. Connect Meta to the webhook

WhatsApp › **Configuration › Webhook**: URL `https://<site>/api/wa/webhook`, verify token =
`WA_VERIFY_TOKEN`, subscribe to **messages**. Staging is behind Vercel Deployment Protection:
add `?x-vercel-protection-bypass=<bypass secret>` to the URL, as for the SMS hook.

## 5. Switch the assistant on for a pilot PG (the team, SQL editor)

```sql
update public.property_settings set whatsapp_assistant = true
where property_id = '<pg id>';
```

Set it back to `false` to pause that PG (the kill switch). Then the owner and one warden open
**Account › WhatsApp** in DwellDesk, tap **Connect WhatsApp**, and send the code from their phone.
