import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, formatINR, localDate, type Paise } from '@dwelldesk/core';
import { Card } from '@dwelldesk/ui';
import { AuthLayout } from '@/components/AuthLayout';
import { ReuploadForm } from '@/components/JoinForm';
import { ResidentForm } from '@/components/ResidentForm';
import { LoginForm } from '@/app/login/LoginForm';
import { joinBed, resendJoinId } from '@/lib/joining-actions';
import { loadJoinView, type OpenJoinView } from '@/lib/joining';
import { PRIVACY_NOTICE } from '@/lib/privacy-notice';
import { sharingLabel } from '@dwelldesk/core';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = {
  title: 'Your bed',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

const cta =
  'flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover';

const rupees = (n: number) => formatINR(n as Paise);

function Terms({ v }: { v: OpenJoinView }) {
  const rows: [string, string][] = [
    ['Moving in', formatDate(localDate(v.join_date), true)],
    ['Room', sharingLabel(v.beds_in_room)],
    ['Notice', `${v.notice_days} days`],
    ['Lock-in', v.lock_in_months ? `${v.lock_in_months} months` : 'None'],
  ];
  return (
    <Card className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <span className="block text-sm text-ink-muted">Rent</span>
          <b className="font-display text-2xl">
            {rupees(v.monthly_rent)}
            <small className="text-sm font-normal text-ink-muted">/month</small>
          </b>
        </div>
        <div>
          <span className="block text-sm text-ink-muted">Deposit</span>
          <b className="font-display text-2xl">{rupees(v.deposit)}</b>
        </div>
        {rows.map(([k, val]) => (
          <div key={k}>
            <span className="block text-sm text-ink-muted">{k}</span>
            <b className="text-base">{val}</b>
          </div>
        ))}
      </div>
      {v.amenities.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="In this room">
          {v.amenities.map((a) => (
            <li key={a} className="rounded-full bg-surface-2 px-3 py-1 text-sm font-semibold">
              ✓ {a}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-ink-muted">
        These terms are fixed. If anything looks wrong, call {v.sent_by || 'your PG'} before you
        continue.
      </p>
    </Card>
  );
}

/** Bed joining link (roadmap 1.7): fixed terms first, then sign in, then a short form. */
export default async function JoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { token } = await params;
  const { step } = await searchParams;
  const v = await loadJoinView(await createClient(), token);

  if (!v) {
    return (
      <AuthLayout
        eyebrow="Joining link"
        title="This link doesn’t work any more"
        sub="Joining links last 48 hours. Ask your PG to send a new one."
      >
        {null}
      </AuthLayout>
    );
  }
  if (v.state === 'used') {
    return (
      <AuthLayout
        eyebrow="Joining link"
        title="This link was already used"
        sub="Each joining link is for one person. If it was meant for you, sign in with the email you used, or ask your PG."
      >
        <Link href={`/j/${token}?step=form`} className={cta}>
          Sign in
        </Link>
      </AuthLayout>
    );
  }

  const place = [v.area, v.city].filter(Boolean).join(', ');
  const first = (v.name ?? '').split(' ')[0];
  const bed = `${v.room}-${v.bed}`;

  if (v.state === 'joined') {
    return (
      <AuthLayout
        eyebrow="All set"
        title={`You’re in, ${first}!`}
        sub={`Room ${bed} at ${v.pg_name} is yours from ${formatDate(localDate(v.join_date), true)}.`}
      >
        {v.id_missing && (
          <ReuploadForm
            token={token}
            reason="Your ID photo didn’t reach us. Please send it again."
            action={resendJoinId}
          />
        )}
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">What happens next</h2>
          {[
            [
              `Move in on ${formatDate(localDate(v.join_date), true)}`,
              `${v.sent_by || 'Your warden'} hands you the keys.`,
            ],
            [
              `Pay ${rupees(v.deposit)} deposit and your first rent`,
              'At the PG desk. Send the proof on your DwellDesk page and get your receipt.',
            ],
            ['Add DwellDesk to your home screen', 'Rent, receipts and repairs in one place.'],
          ].map(([t, d], i) => (
            <div key={t} className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-tint font-display font-bold text-primary">
                {i + 1}
              </span>
              <span>
                <b className="block text-base">{t}</b>
                <span className="block text-sm text-ink-muted">{d}</span>
              </span>
            </div>
          ))}
        </Card>
        <Link href="/me" className={cta}>
          Open my page
        </Link>
      </AuthLayout>
    );
  }

  if (step === 'form') {
    const session = await getSession();
    if (!session) {
      return (
        <AuthLayout
          eyebrow="Step 1 · your account"
          title="First, sign in"
          sub="New to DwellDesk? We’ll create your account. Been here before? We’ll sign you in."
          back={{ href: `/j/${token}` }}
        >
          <LoginForm intent="signin" next={`/j/${token}?step=form`} />
          <p className="text-sm text-ink-muted">
            Use the email you’ll keep. Rent reminders and receipts come here.
          </p>
        </AuthLayout>
      );
    }
    return (
      <main className="mx-auto w-full max-w-md px-5 py-6">
        <p className="mb-4 text-sm font-semibold uppercase tracking-wider text-ink-muted">
          {v.pg_name} · Room {bed}
        </p>
        <ResidentForm
          token={token}
          view={{ pg_name: v.pg_name, house_rules: v.house_rules, notice_days: v.notice_days }}
          notice={PRIVACY_NOTICE}
          defaultName={v.name ?? session.context?.fullName ?? ''}
          defaultPhone={v.phone ?? ''}
          action={joinBed}
          submitLabel="Join"
        />
      </main>
    );
  }

  return (
    <AuthLayout
      eyebrow={`${v.sent_by || 'Your PG'} sent you this`}
      title={first ? `${first}, your bed is ready` : 'Your bed is ready'}
      sub={`Room ${v.room} · Bed ${v.bed} at ${v.pg_name}${place ? `, ${place}` : ''}`}
    >
      <Terms v={v} />
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted">
        <span>⏱ 3 minutes</span>
        <span>🪪 Your ID</span>
        <span>📞 A parent’s number</span>
      </p>
      <Link href={`/j/${token}?step=form`} className={cta}>
        Looks good, let’s go
      </Link>
    </AuthLayout>
  );
}
