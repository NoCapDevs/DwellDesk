/**
 * The load test, on this computer: local Supabase with sample.sql, the built app, and a stand-in for
 * Meta. Starts and stops the app itself, on port 3000.
 * Spec: docs/specs/2026-12-26-wa-task-13-load-security/spec.md
 *
 *   pnpm db:reset && pnpm build
 *   docker exec -i supabase_db_dwelldesk psql -U postgres < apps/web/scripts/load/sample.sql
 *   cd apps/web && node scripts/load/run.mjs            (about 35 minutes)
 *   node scripts/load/run.mjs 15 steady,trouble         (to rehearse: shorter, and only some parts)
 *
 * Parts: steady, burst, rent, trouble, outage. Afterwards `pnpm db:reset` removes the sample PGs and what this
 * changes in the database (sending hours and limits).
 */
import { execFile, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import { parseEnv, promisify } from 'node:util';
import { startMeta } from './meta.mjs';

const STEADY = Number(process.argv[2] ?? 600);
const PARTS = process.argv[3]?.split(',');
const APP = 'http://127.0.0.1:3000';
const META_PORT = 4010;
const env = parseEnv(fs.readFileSync('.env.local', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (s) => console.info(`${new Date().toISOString().slice(11, 19)} ${s}`);
// Never blocks: the stand-in answers from this same process.
const sql = async (q) =>
  (
    await promisify(execFile)(
      'docker',
      ['exec', 'supabase_db_dwelldesk', 'psql', '-U', 'postgres', '-qAt', '-F', '\t', '-c', q],
      { maxBuffer: 1 << 28 },
    )
  ).stdout.trim();
const rows = async (q) =>
  (await sql(q))
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => l.split('\t'));

if ((await sql("select count(*) from properties where name like 'Load test %'")) !== '500')
  throw new Error('Run sample.sql first');
// Alerts go at any hour while this runs.
await sql(`create or replace function public.wa_open_hours(p_at timestamptz) returns boolean
  language sql immutable set search_path = '' as 'select true';
  update public.wa_settings set messages_on = false, people_limit = 1000000, messages_a_minute = 20 where id;`);

let app;
async function startApp() {
  app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', '3000'], {
    env: {
      ...process.env,
      ...{ WA_SEND_MODE: 'graph', WA_PHONE_NUMBER_ID: '1', WA_ACCESS_TOKEN: 'load-test' },
      ...{ WA_GRAPH_URL: `http://127.0.0.1:${META_PORT}`, EMAIL_HOST: 'log' },
    },
    stdio: ['ignore', fs.openSync('load-app.log', 'a'), fs.openSync('load-app.log', 'a')],
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${APP}/login`).catch(() => null)) return;
    await sleep(100);
  }
  throw new Error('The app did not start');
}

const meta = await startMeta(META_PORT);
await startApp();

/** Every message we sent: id -> when, and what should come back. */
const sent = new Map();
/** How long Meta waits for our "OK", in milliseconds. */
const accepted = [];
let count = 0;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const pad = (n, l) => String(n).padStart(l, '0');
// As in sample.sql.
const letters = (n, l) => pad(n, l).replace(/\d/g, (d) => 'abcdefghij'[d]);
const pgOf = (wa) => Math.floor(Number(wa.slice(4)) / (wa.startsWith('9180') ? 100 : 1));

/** Like Meta: signed, and when not accepted, sent again. */
async function webhook(value, name) {
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      { changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', ...value } }] },
    ],
  });
  const sig = createHmac('sha256', env.WA_APP_SECRET).update(body).digest('hex');
  for (let i = 0; i < 60; i++) {
    const at = Date.now();
    const res = await fetch(`${APP}/api/wa/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${sig}` },
      body,
    }).catch(() => null);
    if (res?.ok) {
      accepted.push(Date.now() - at);
      return;
    }
    await sleep(1000);
  }
  say(`never accepted: ${name}`);
}

/** `kind`: typed, tapped on a reply, or tapped on an automatic message. */
function post(from, kind, text) {
  const id = `wamid.load-in-${process.pid}-${++count}`;
  sent.set(id, { at: Date.now(), phase, from, text });
  const message = {
    ...{ id, from, timestamp: String(Math.floor(Date.now() / 1000)) },
    ...{
      text: { type: 'text', text: { body: text } },
      template: { type: 'button', button: { payload: text, text: 'x' } },
      interactive: {
        type: 'interactive',
        interactive: { type: 'button_reply', button_reply: { id: text, title: 'x' } },
      },
    }[kind],
  };
  return webhook({ messages: [message] }, id);
}
meta.onStatus = (s, status) => {
  const at = String(Math.floor(Date.now() / 1000));
  const report = { id: s.id, status, timestamp: at, recipient_id: s.to };
  const p = webhook({ statuses: [{ ...report, biz_opaque_callback_data: s.ref }] }, s.id).then(
    () => void (s.told = status),
  );
  track(p);
  return p;
};

let phase = '';
const jobs = new Set();
const track = (p) => {
  jobs.add(p);
  void p.finally(() => jobs.delete(p));
};
/** Someone asks something: mostly questions, some cash to record, some we can't understand. */
function ask(pg = 1 + Math.floor(Math.random() * 500)) {
  const who = pick(['9170', '9171']) + pad(pg, 8);
  const first = `R${letters(1 + Math.floor(Math.random() * 40), 2)}`;
  const person = `${first} X${letters(pg, 3)}`;
  const text = pick([
    ...['today', 'rent due', 'rent due', 'empty beds', 'complaints', 'cash with warden'],
    ...['approvals', person, first, '101', 'menu', 'kab tak hoga bhai'],
    `cash ${5000 + pg} ${pick([person, first, '101'])}`,
  ]);
  track(post(who, 'text', text));
}
const offered = ({ interactive, template }) => [
  ...(interactive?.action?.buttons ?? []).map((b) => b.reply.id),
  ...(interactive?.action?.sections ?? []).flatMap((x) => x.rows.map((r) => r.id)),
  ...(template?.components ?? []).flatMap((c) =>
    c.sub_type === 'quick_reply' ? [c.parameters[0].payload] : [],
  ),
];
// Whoever is asked to confirm, confirms. Otherwise some tap one of the buttons, after reading.
meta.onSend = (s) => {
  const ids = offered(s.body);
  const tap =
    ids.find((id) => id.startsWith('do:')) ??
    (ids.length > 0 && Math.random() < 0.3 ? pick(ids) : null);
  if (tap) track(sleep(1000 + Math.random() * 4000).then(() => post(s.to, s.type, tap)));
};
async function steady(name, seconds, perSecond) {
  phase = name;
  say(`${name}: ${perSecond} a second for ${seconds} seconds`);
  const end = Date.now() + seconds * 1000;
  for (let next = Date.now(); next < end; next += 1000 / perSecond) {
    await sleep(Math.max(0, next - Date.now()));
    ask();
  }
}
const left = async () =>
  Number(await sql("select count(*) from wa_messages where work_status in ('waiting', 'working')"));
async function drain(seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end && ((await left()) > 0 || jobs.size > 0)) await sleep(500);
  say(`left waiting: ${await left()}`);
}

const alertsLeft = async () =>
  Number(
    await sql(`select count(*) from wa_messages where kind = 'alert' and next_try_at <= now() + interval '6 minutes'
      and send_status in ('queued', 'reserved', 'unclear', 'email', 'emailing')`),
  );

const parts = {
  async steady() {
    await steady('steady', STEADY, 5);
    await drain(30);
  },
  async burst() {
    phase = 'burst';
    say('burst: 50 in a second, then 200 people in a minute');
    for (let i = 1; i <= 50; i++) ask(i);
    await sleep(5000);
    for (let i = 101; i <= 300; i++) {
      ask(i);
      await sleep(300);
    }
    await drain(30);
  },
  /** Thousands of automatic messages while people write, and the app killed in the middle of it. */
  async rent() {
    await sql('update public.wa_settings set messages_on = true where id');
    const start = Date.now();
    const queued = await sql('select public.wa_find_missing_alerts(110)');
    say(
      `rent day: ${queued} automatic messages queued in ${Math.round((Date.now() - start) / 1000)} s`,
    );
    const first = Date.now();
    await steady('rent day', 60, 5);
    await drain(30);
    say(
      `${await alertsLeft()} automatic messages left after ${Math.round((Date.now() - first) / 1000)} s`,
    );

    say('the app is killed and started again while people write');
    const killed = steady('app killed', 15, 5);
    await sleep(5000);
    app.kill('SIGKILL');
    await sleep(2000);
    await startApp();
    await killed;
    await drain(STEADY < 600 ? 60 : 240);

    // A rehearsal doesn't wait for all of them.
    const end = Date.now() + (STEADY < 600 ? 60 : 1500) * 1000;
    while ((await alertsLeft()) > 0 && Date.now() < end) await sleep(2000);
    say(
      `${await alertsLeft()} automatic messages left after ${Math.round((Date.now() - first) / 1000)} s`,
    );
    await sql('update public.wa_settings set messages_on = false where id');
  },
  async trouble() {
    meta.mode = 'slow';
    await steady('Meta slow', 20, 3);
    await drain(60);

    meta.mode = 'failing';
    await steady('Meta failing', 10, 3);
    meta.mode = 'usual';
    await meta.close();
    await steady('Meta unreachable', 10, 3);
    await meta.open();
    await drain(180);
  },
  /**
   * Meta away for 10 minutes. Tries come after 1, 5 and 30 minutes, so the first three fail and the last
   * must reach everyone, once. The waits are skipped: each time, what waits is made due now.
   */
  async outage() {
    await meta.close();
    await steady('Meta away 10 min', 10, 3);
    for (let i = 0; i < 2; i++) await nextTry();
    const tries = await sql(
      "select max(attempts) from wa_messages where work_status = 'waiting' and error is not null",
    );
    say(`Meta is back after ${tries} failed tries`);
    await meta.open();
    for (let i = 0; i < 20 && ((await left()) > 0 || jobs.size > 0); i++) await nextTry();
    say(`left waiting: ${await left()}`);
  },
};
/** Makes everything that waits due, and wakes the app as the scheduler does. */
async function nextTry() {
  const working = "select count(*) from wa_messages where work_status = 'working'";
  while ((await sql(working)) !== '0') await sleep(300);
  await sql("update public.wa_messages set next_try_at = now() where work_status = 'waiting'");
  await fetch(`${APP}/api/wa/work`, {
    method: 'POST',
    headers: { 'x-wa-work-key': env.WA_WORK_KEY },
  });
  await sleep(2000);
}

try {
  for (const name of PARTS ?? Object.keys(parts)) {
    await parts[name]();
    await report();
  }
  // A message that failed twice is tried again after 5 minutes.
  if (STEADY >= 600 && (await left()) > 0) {
    await drain(480);
    await report();
  }
} finally {
  app.kill();
  await meta.close();
}
process.exit(0);

/** True when a message has a PG, surname or amount that isn't of the PG it went to. */
function aboutOther(s) {
  const text = JSON.stringify(s.body);
  const pg = pgOf(s.to);
  const all = (re) => [...text.matchAll(re)].map((x) => x[1]);
  return (
    all(/Load test (\d+)/g).some((n) => Number(n) !== pg) ||
    all(/ X([a-j]{3})\b/g).some((n) => n !== letters(pg, 3)) ||
    all(/₹([\d,]+)/g).some((a) => Number(a.replaceAll(',', '')) % (5000 + pg) !== 0)
  );
}

async function report() {
  // Every report is in, except "read" ones still to come.
  for (let i = 0; i < 60 && jobs.size > 0; i++) await sleep(500);
  const good = new Map();
  for (const s of meta.sends) if (s.ok) good.set(s.ref, [...(good.get(s.ref) ?? []), s]);
  const found =
    await rows(`select m.wa_message_id, m.work_status, coalesce(m.error, ''), coalesce(r.id::text, '')
    from wa_messages m left join wa_messages r on r.reply_to = m.id where m.wa_message_id like 'wamid.load-in-${process.pid}-%'`);
  const byId = new Map(found.map(([id, status, error, reply]) => [id, { status, error, reply }]));
  const phases = {};
  const wrong = [];
  let checked = 0;
  for (const [id, m] of sent) {
    const p = (phases[m.phase] ??= { sent: 0, saved: 0, answered: 0, times: [], failed: {} });
    p.sent++;
    const row = byId.get(id);
    if (!row) continue;
    p.saved++;
    const first = good.get(row.reply)?.[0];
    if (!first) {
      const why = row.error || row.status;
      p.failed[why] = (p.failed[why] ?? 0) + 1;
      continue;
    }
    p.answered++;
    p.times.push(first.at - m.at);
    if (/₹| X[a-j]{3}\b/.test(JSON.stringify(first.body))) checked++;
    if (first.to !== m.from || aboutOther(first))
      wrong.push(`${m.text}: ${JSON.stringify(first.body)}`);
  }
  const at = (list, q) => {
    const t = [...list].sort((a, b) => a - b);
    return `${((t[Math.min(t.length - 1, Math.floor(t.length * q))] ?? 0) / 1000).toFixed(1)} s`;
  };
  console.info(
    '\nPhase             Sent  Saved  Answered  Half in   95% in   Slowest  Not answered',
  );
  for (const [name, p] of Object.entries(phases)) {
    console.info(
      name.padEnd(17),
      ...[p.sent, p.saved, p.answered].map((n) => String(n).padStart(5)),
      ...[0.5, 0.95, 1].map((q) => at(p.times, q).padStart(8)),
      ' ',
      JSON.stringify(p.failed),
    );
  }
  const twice = [...good.values()].filter((s) => s.length > 1);
  const alerts = [...good.values()].filter((s) => s[0].type === 'template');
  const told = meta.sends.filter((s) => s.told).map((s) => [s.ref, s.told]);
  const status = new Map(
    await rows("select id, send_status from wa_messages where direction = 'out'"),
  );
  const rank = ['sent', 'delivered', 'read'];
  const missed = told.filter(([ref, t]) => rank.indexOf(status.get(ref)) < rank.indexOf(t));
  console.info(
    `Webhook calls accepted: ${accepted.length}, 95% in ${at(accepted, 0.95)}, slowest ${at(accepted, 1)}`,
  );
  console.info(`Automatic messages sent: ${alerts.length}`);
  console.info(
    `Sent twice: ${twice.length} (${twice.filter(([s]) => s.type === 'template').length} automatic)`,
  );
  console.info(`Saved but not finished: ${await left()}`);
  console.info(`Delivery reports not recorded: ${missed.length}`);
  console.info(
    `Replies about another PG: ${wrong.length} (${checked} had a name or amount to check)`,
  );
  for (const w of wrong.slice(0, 5)) console.info(`  ${w}`);
  const crossed = alerts.filter(([s]) => aboutOther(s));
  console.info(`Automatic messages about another PG: ${crossed.length}`);
  for (const [s] of crossed.slice(0, 5)) console.info(`  ${s.to}: ${JSON.stringify(s.body)}`);
  console.info('');
}
