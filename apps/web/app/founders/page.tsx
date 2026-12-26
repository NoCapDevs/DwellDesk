import Link from 'next/link';
import type { ReactNode } from 'react';
import { AppHeader, Card, StatusPill } from '@dwelldesk/ui';
import { signOut } from '@/app/login/actions';
import { TextField } from '@/components/fields';
import {
  EMAIL_TEXT,
  figureNames,
  founderQuery,
  foundersHref,
  loadFailed,
  loadNotUnderstood,
  loadOverview,
  loadPgs,
  MESSAGE_TYPES,
  PAGE_SIZE,
  reasonText,
  waited,
  type FounderOverview,
  type FounderPg,
  type FounderQuery,
} from '@/lib/founders';
import { createClient, type Supabase } from '@/lib/supabase/server';
import { ConfirmSwitch, TryAgain } from './Controls';

export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    ...{ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

const TABS = [
  ['failed', 'Failed'],
  ['words', 'Not understood'],
  ['pgs', 'PGs'],
  ['switches', 'Switches'],
] as const;

/** WhatsApp for the DwellDesk team. Anyone who isn't a founder gets "not found". */
export default async function FoundersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const db = await createClient();
  const top = await loadOverview(db); // refuses everyone else
  const q = founderQuery(await searchParams);
  return (
    <>
      <AppHeader
        place="Founders"
        action={
          <form action={signOut}>
            <button type="submit" className="min-h-tap text-base font-semibold text-ink-muted">
              Sign out
            </button>
          </form>
        }
      />
      <main className="mx-auto max-w-[1120px] space-y-4 px-4 py-4 min-[900px]:px-8">
        <h1 className="text-2xl font-bold">WhatsApp</h1>
        <Top top={top} />
        <Figures figures={top.figures} />
        <nav aria-label="Parts" className="flex flex-wrap gap-2">
          {TABS.map(([tab, label]) => (
            <Link
              key={tab}
              href={foundersHref({ tab })}
              // Reading "Not understood" is recorded, so only a tap may load it.
              prefetch={false}
              aria-current={q.tab === tab ? 'page' : undefined}
              className="min-h-tap content-center rounded-full border border-line px-3 text-base font-semibold aria-[current=page]:border-ink aria-[current=page]:bg-ink aria-[current=page]:text-white"
            >
              {label}
            </Link>
          ))}
        </nav>
        {q.tab === 'failed' && <Failed db={db} q={q} />}
        {q.tab === 'words' && <NotUnderstood db={db} />}
        {q.tab === 'pgs' && <Pgs db={db} q={q} />}
        {q.tab === 'switches' && <Switches top={top} />}
      </main>
    </>
  );
}

function Top({ top }: { top: FounderOverview }) {
  const stats: [string, string][] = [
    ['Oldest waiting', top.waiting_since ? waited(top.waiting_since, Date.now()) : 'Nothing'],
    ['Failed today', String(top.failed_today)],
    ['People messaged, 24 hours', `${top.people} of ${top.people_limit}`],
    ['Emails today', top.email_on ? `${top.emails} of ${top.emails_limit}` : 'No mailbox yet'],
  ];
  return (
    <Card>
      {(!top.assistant_on || !top.messages_on) && (
        <p className="mb-3 rounded-md bg-danger-tint p-3 text-base font-semibold text-danger">
          {top.assistant_on
            ? 'Automatic messages are off for every PG.'
            : 'The whole assistant is off for every PG.'}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-3 min-[900px]:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-ink-muted">{label}</dt>
            <dd className="num text-lg font-bold">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Each morning: are the answers on WhatsApp the website's figures? Never the amounts. */
function Figures({ figures: f }: { figures: FounderOverview['figures'] }) {
  // A day and two hours: the morning's check didn't run.
  const missed = !!f && Date.now() - Date.parse(f.at) > 26 * 3_600_000;
  const bad = 'rounded-md bg-danger-tint p-3 text-base font-semibold text-danger';
  return (
    <section aria-labelledby="figures-h">
      <Card className="space-y-2">
        <h2 id="figures-h" className="text-lg font-bold">
          WhatsApp and website figures
        </h2>
        {!f ? (
          <p className="text-base">Not checked yet. It runs every morning at 6.</p>
        ) : (
          <>
            {f.different.length > 0 ? (
              <ul className={`${bad} space-y-1`}>
                {f.different.map((d) => (
                  <li key={`${d.pg}|${d.city}`}>
                    {d.pg}, {d.city}: {figureNames(d.figures)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-base font-semibold">
                No difference{f.same_since && ` since ${when(f.same_since)}`}
              </p>
            )}
            {missed && <p className={bad}>This morning’s check didn’t run.</p>}
            <p className="text-base text-ink-muted">
              {f.checked < f.live ? `${f.checked} of ${f.live}` : f.checked}{' '}
              {f.live === 1 ? 'PG' : 'PGs'} checked, {when(f.at)}
            </p>
          </>
        )}
      </Card>
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => (
  <Card>
    <p className="text-base">{children}</p>
  </Card>
);

const searchButton =
  'min-h-12 w-full rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover';

function Pages({ q, count }: { q: FounderQuery; count: number }) {
  const last = Math.max(1, Math.ceil(count / PAGE_SIZE));
  if (last === 1 && q.page === 1) return null;
  const link = 'min-h-tap content-center font-semibold text-primary';
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-base">
      {q.page > 1 ? (
        <Link
          prefetch={false}
          className={link}
          href={foundersHref({ ...q, page: Math.min(q.page - 1, last) })}
        >
          Newer
        </Link>
      ) : (
        <span />
      )}
      <span>
        Page {q.page} of {last}
      </span>
      {q.page < last ? (
        <Link prefetch={false} className={link} href={foundersHref({ ...q, page: q.page + 1 })}>
          Older
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

async function Failed({ db, q }: { db: Supabase; q: FounderQuery }) {
  const { count, rows } = await loadFailed(db, q);
  const filtered = Boolean(q.pg || q.day || q.type);
  return (
    <section aria-labelledby="failed-h" className="space-y-3">
      <h2 id="failed-h" className="text-lg font-bold">
        {count} failed{filtered ? '' : ' in the last 30 days'}
      </h2>
      <Card>
        <form
          key={foundersHref(q)}
          action="/founders"
          className="grid gap-3 min-[900px]:grid-cols-4 min-[900px]:items-end"
        >
          <TextField name="pg" label="PG name" defaultValue={q.pg} type="search" />
          <TextField name="day" label="Day" defaultValue={q.day} type="date" />
          <div>
            <label htmlFor="type" className="mb-1 block text-base font-semibold">
              Message
            </label>
            <select
              id="type"
              name="type"
              defaultValue={q.type}
              className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-lg"
            >
              <option value="">All</option>
              {Object.entries(MESSAGE_TYPES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className={searchButton}>
            Find
          </button>
        </form>
        {filtered && (
          <Link
            href="/founders"
            prefetch={false}
            className="mt-2 inline-block min-h-tap content-center text-base font-semibold text-primary"
          >
            Clear filters
          </Link>
        )}
      </Card>
      {rows.length === 0 && (
        <Empty>{filtered ? 'Nothing failed that matches.' : 'Nothing has failed.'}</Empty>
      )}
      <ul className="space-y-3">
        {rows.map((r) => {
          const type = MESSAGE_TYPES[r.type] ?? r.type;
          const where = r.pg ? `${r.pg}, ${r.city}` : 'No PG';
          return (
            <li key={r.id}>
              <Card className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 text-base font-bold">{where}</p>
                  <p className="text-sm text-ink-muted">{when(r.at)}</p>
                </div>
                <p className="text-base">
                  {type}, to {r.to_role === 'unknown' ? 'someone' : `the ${r.to_role}`}
                </p>
                <p className="text-base font-semibold text-danger">{reasonText(r.error)}</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-ink-muted">
                    {r.tries} {r.tries === 1 ? 'try' : 'tries'} · {EMAIL_TEXT[r.email]}
                  </p>
                  {r.can_retry && <TryAgain id={r.id} label={`${type}, ${where}`} />}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      <Pages q={q} count={count} />
    </section>
  );
}

async function NotUnderstood({ db }: { db: Supabase }) {
  const rows = await loadNotUnderstood(db);
  return (
    <section aria-labelledby="words-h" className="space-y-3">
      <div>
        <h2 id="words-h" className="text-lg font-bold">
          Not understood
        </h2>
        <p className="text-base text-ink-muted">
          The newest 100 from owners and wardens in 90 days. They may name a resident, so opening
          this list is recorded.
        </p>
      </div>
      {rows.length === 0 && <Empty>Every message was understood.</Empty>}
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={`${r.at}${r.text}`}>
            <Card className="space-y-1">
              <p className="whitespace-pre-wrap break-words text-base font-semibold">{r.text}</p>
              <p className="text-sm text-ink-muted">
                {r.pg} · {r.role ?? 'unknown'} · {when(r.at)}
                {r.times > 1 && ` · ${r.times} times`}
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SEAT = { none: 'not chosen', chosen: 'not connected', connected: 'connected' } as const;
const PARTS = [
  ['answers', 'Answers', 'Replies to questions'],
  ['actions', 'Actions', 'Record cash, approve, mark fixed. Needs answers on'],
  ['messages', 'Automatic messages', 'The nine messages we send first'],
] as const;

async function Pgs({ db, q }: { db: Supabase; q: FounderQuery }) {
  const { count, rows } = await loadPgs(db, q.pg, q.page);
  return (
    <section aria-labelledby="pgs-h" className="space-y-3">
      <h2 id="pgs-h" className="text-lg font-bold">
        {count} {count === 1 ? 'PG' : 'PGs'}
      </h2>
      <Card>
        <form
          key={q.pg}
          action="/founders"
          className="grid gap-3 min-[900px]:grid-cols-4 min-[900px]:items-end"
        >
          <input type="hidden" name="tab" value="pgs" />
          <TextField name="pg" label="PG name" defaultValue={q.pg} type="search" />
          <button type="submit" className={searchButton}>
            Find
          </button>
        </form>
      </Card>
      {rows.length === 0 && <Empty>No live PG matches.</Empty>}
      <ul className="grid gap-3 min-[900px]:grid-cols-2">
        {rows.map((p) => (
          <li key={p.id}>
            <PgCard p={p} />
          </li>
        ))}
      </ul>
      <Pages q={q} count={count} />
    </section>
  );
}

function PgCard({ p }: { p: FounderPg }) {
  const where = `${p.name}, ${p.city}`;
  return (
    <div role="group" aria-label={where}>
      <Card className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="min-w-0 text-base font-bold">{where}</p>
          {p.failed > 0 && (
            <Link href={foundersHref({ pg: p.name })} prefetch={false}>
              <StatusPill tone="bad">{p.failed} failed</StatusPill>
            </Link>
          )}
        </div>
        <p className="text-base">
          Owner {p.owner === 'none' ? 'not connected' : SEAT[p.owner]}, warden {SEAT[p.warden]}
        </p>
        <p className="text-base text-ink-muted">
          7 days: {p.in_7} in, {p.out_7} out. 30 days: {p.in_30} in, {p.out_30} out.
        </p>
        <div className="space-y-2 border-t border-line pt-2">
          {PARTS.map(([part, label, hint]) => (
            <ConfirmSwitch key={part} {...{ pg: p.id, part, label, hint, where }} on={p[part]} />
          ))}
        </div>
      </Card>
    </div>
  );
}

function Switches({ top }: { top: FounderOverview }) {
  return (
    <section aria-labelledby="switches-h" className="space-y-3">
      <div>
        <h2 id="switches-h" className="text-lg font-bold">
          For every PG
        </h2>
        <p className="text-base text-ink-muted">
          Each PG’s own switches stay as they are and count again when these are on.
        </p>
      </div>
      <Card className="space-y-3">
        <ConfirmSwitch
          pg={null}
          part="messages"
          on={top.messages_on}
          label="All automatic messages"
          hint="Answers still work when this is off"
          where="every PG"
        />
        <ConfirmSwitch
          pg={null}
          part="assistant"
          on={top.assistant_on}
          label="The whole assistant"
          hint="Off stops answers, actions and messages"
          where="every PG"
        />
      </Card>
    </section>
  );
}
