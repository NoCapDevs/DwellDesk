// Submits DwellDesk's WhatsApp templates to Meta for approval. Guide: docs/setup/whatsapp.md
//   node scripts/wa-templates.mjs https://<site>            shows what would be sent
//   node scripts/wa-templates.mjs https://<site> --submit   sends it
// Needs WA_BUSINESS_ACCOUNT_ID and WA_ACCESS_TOKEN in the environment for --submit.
import { TEMPLATE_LANGUAGE, TEMPLATES, VIEW_PATH } from '../lib/wa/templates.ts';

const [site, flag] = process.argv.slice(2);
if (!site?.startsWith('https://')) {
  console.error('Give the web address the View buttons open, e.g. https://dwell-desk.vercel.app');
  process.exit(1);
}
// The end of the address is filled in for each message, so Meta wants a sample.
const view = new URL(VIEW_PATH, site).href;
const button = ({ kind, text }) =>
  kind === 'view'
    ? {
        type: 'URL',
        text,
        url: `${view}{{1}}`,
        example: [`${view}aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1eF`],
      }
    : { type: 'QUICK_REPLY', text };
const payloads = Object.entries(TEMPLATES).map(([name, t]) => ({
  name,
  language: TEMPLATE_LANGUAGE,
  category: 'UTILITY',
  components: [
    { type: 'BODY', text: t.body, example: { body_text: [t.example] } },
    { type: 'BUTTONS', buttons: t.buttons.map(button) },
  ],
}));

if (flag !== '--submit') {
  console.info(JSON.stringify(payloads, null, 2));
  console.info('\nNothing was sent. Add --submit to send these to Meta.');
} else {
  const { WA_BUSINESS_ACCOUNT_ID: account, WA_ACCESS_TOKEN: token } = process.env;
  const version = process.env.WA_GRAPH_VERSION || 'v25.0';
  if (!account || !token) {
    console.error('Set WA_BUSINESS_ACCOUNT_ID and WA_ACCESS_TOKEN first.');
    process.exit(1);
  }
  for (const payload of payloads) {
    const res = await fetch(`https://graph.facebook.com/${version}/${account}/message_templates`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      console.info(`${payload.name}: ${json.status ?? 'submitted'}`);
    } else {
      process.exitCode = 1;
      console.error(
        `${payload.name}: ${json.error?.error_user_msg ?? json.error?.message ?? res.status}`,
      );
    }
  }
}
