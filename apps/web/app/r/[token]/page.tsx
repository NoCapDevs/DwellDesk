import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { AuthLayout } from '@/components/AuthLayout';
import { ResidentForm } from '@/components/ResidentForm';
import { LoginForm } from '@/app/login/LoginForm';
import { PRIVACY_NOTICE } from '@/lib/privacy-notice';
import { linkViewSchema, RESIDENTS_TOKEN } from '@/lib/residents';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Your stay', robots: { index: false } };

const cta =
  'flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover';

/** The residents' link (roadmap 1.6): people already living at the PG set up their stay. */
export default async function ResidentsLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { token } = await params;
  const { step } = await searchParams;
  const supabase = await createClient();
  const { data } = RESIDENTS_TOKEN.test(token)
    ? await supabase.rpc('residents_link_view', { p_token: token })
    : { data: null };
  const view = linkViewSchema.parse(data ?? null);

  if (!view) {
    return (
      <AuthLayout
        eyebrow="Residents’ link"
        title="This link isn’t valid"
        sub="Ask your warden for the right one."
      >
        {null}
      </AuthLayout>
    );
  }
  const place = [view.area, view.city].filter(Boolean).join(', ');
  const eyebrow = `${view.pg_name} · ${place}`;
  const mine = view.mine;

  if (mine && mine.status !== 'rejected') {
    const first = mine.full_name.split(' ')[0];
    const confirmed = mine.status === 'confirmed';
    return (
      <AuthLayout
        eyebrow={eyebrow}
        title={confirmed ? `You’re confirmed, ${first}` : `Thanks, ${first}!`}
        sub={
          confirmed
            ? `Room ${mine.room}-${mine.bed} at ${view.pg_name} is yours on DwellDesk.`
            : `Your warden will check Room ${mine.room}-${mine.bed} against the register, usually within a day.`
        }
      >
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">What happens next</h2>
          {[
            ['Your warden confirms your details', 'Come back to this link to see it.'],
            ['Your rent shows up on your page', 'Pay at the PG desk and send the proof there.'],
            ['Raise repairs from your phone', 'No more chasing on WhatsApp.'],
          ].map(([t, d], i) => (
            <div key={t} className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ok-tint font-display font-bold text-ok">
                {i + 1}
              </span>
              <span>
                <b className="block text-base">{t}</b>
                <span className="block text-sm text-ink-muted">{d}</span>
              </span>
            </div>
          ))}
        </Card>
        {confirmed && view.state === 'locked' && (
          <Link href="/me" className={cta}>
            Open my page
          </Link>
        )}
      </AuthLayout>
    );
  }

  if (view.state !== 'open') {
    return (
      <AuthLayout
        eyebrow={eyebrow}
        title="This link has closed"
        sub="Your PG has finished moving residents to DwellDesk. Talk to your warden."
      >
        {null}
      </AuthLayout>
    );
  }

  const session = await getSession();
  if (step === 'form') {
    if (!session) {
      return (
        <AuthLayout
          eyebrow="Step 1 · your account"
          title="First, sign in"
          sub="New to DwellDesk? We’ll create your account. Been here before? We’ll sign you in."
          back={{ href: `/r/${token}` }}
        >
          <LoginForm intent="signin" next={`/r/${token}?step=form`} />
          <p className="text-sm text-ink-muted">
            Use the email you’ll keep. Rent reminders and receipts come here.
          </p>
        </AuthLayout>
      );
    }
    return (
      <main className="mx-auto w-full max-w-md px-5 py-6">
        <p className="mb-4 text-sm font-semibold uppercase tracking-wider text-ink-muted">
          {eyebrow}
        </p>
        {mine?.status === 'rejected' && (
          <p role="status" className="mb-4 rounded-card bg-notice-tint p-3 text-base">
            Your warden said Room {mine.room}-{mine.bed} isn’t yours. Pick your own bed, or talk to
            them.
          </p>
        )}
        <ResidentForm
          token={token}
          view={view}
          notice={PRIVACY_NOTICE}
          defaultName={session.context?.fullName ?? ''}
        />
      </main>
    );
  }

  return (
    <AuthLayout
      eyebrow="Shared in your PG’s group"
      title={`${view.pg_name} is moving to DwellDesk`}
      sub="Set up your stay in 2 minutes. See your rent, get receipts, raise repairs, all in one place."
    >
      <Card className="space-y-3">
        <b className="block text-base">How it works</b>
        {[
          'Pick your room and bed',
          'Add your details, a family contact and your ID',
          'Your warden checks it against the register',
        ].map((t, i) => (
          <div key={t} className="flex items-center gap-3 text-base">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 font-display font-bold">
              {i + 1}
            </span>
            {t}
          </div>
        ))}
        <p className="text-sm text-ink-muted">
          {view.confirmed > 0 ? `${view.confirmed} residents have already joined. ` : ''}You never
          type your rent or deposit; the PG adds those.
        </p>
      </Card>
      <Link href={`/r/${token}?step=form`} className={cta}>
        Start
      </Link>
    </AuthLayout>
  );
}
