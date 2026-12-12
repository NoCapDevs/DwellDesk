import type { Metadata } from 'next';
import { formatDate, formatINR, localDate, type Paise } from '@dwelldesk/core';
import { AppHeader, Card } from '@dwelldesk/ui';
import { JoinForm, ReuploadForm } from '@/components/JoinForm';
import { loadJoinView } from '@/lib/joining';
import { reuploadId, submitJoining } from '@/lib/joining-actions';
import { PRIVACY_NOTICE } from '@/lib/privacy-notice';

export const metadata: Metadata = {
  title: 'Join your PG',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

/** Joining link (roadmap 1.7): no app, no login. */
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await loadJoinView(token);

  if (!v) {
    return (
      <>
        <AppHeader pgName="DwellDesk" location="Your PG" />
        <main className="mx-auto max-w-screen-sm space-y-4 px-4 pt-6">
          <Card className="space-y-2">
            <h1 className="text-xl font-bold">This joining link doesn&apos;t work</h1>
            <p className="text-base">
              It may have expired (links last 7 days). Ask your PG to send a new one.
            </p>
          </Card>
        </main>
      </>
    );
  }

  const location = v.property ? `${v.property.name} · ${v.property.city}` : '';
  let body: React.ReactNode;
  if (v.state === 'open') {
    body = (
      <JoinForm
        token={token}
        houseRules={v.house_rules}
        notice={PRIVACY_NOTICE}
        action={submitJoining}
      />
    );
  } else if (v.state === 'needs_id') {
    body = <ReuploadForm token={token} reason={v.reject_reason} action={reuploadId} />;
  } else {
    const text = {
      submitted: 'Thanks! Your PG has your details and will confirm your bed soon.',
      approved: 'You’re all set. Your PG will send you your page for rent and complaints.',
      cancelled: 'This booking was cancelled. Talk to your PG.',
    }[v.state];
    body = (
      <Card>
        <p className="text-lg">{text}</p>
      </Card>
    );
  }

  return (
    <>
      <AppHeader pgName={v.pg_name} location={location} />
      <main className="mx-auto max-w-screen-sm space-y-4 px-4 pb-16 pt-4">
        <div>
          <h1 className="text-2xl font-extrabold text-brand-900">
            {v.first_name ? `Hi ${v.first_name}` : `Join ${v.pg_name}`}
          </h1>
          <p className="text-base text-ink-muted">
            {v.place} · from {formatDate(localDate(v.join_date), true)}
          </p>
          {(v.monthly_rent || v.deposit) && (
            <p className="text-base text-ink-muted">
              {v.monthly_rent ? `Rent ${formatINR(v.monthly_rent as Paise)} a month` : ''}
              {v.monthly_rent && v.deposit ? ' · ' : ''}
              {v.deposit ? `Deposit ${formatINR(v.deposit as Paise)}` : ''}
            </p>
          )}
        </div>
        {body}
      </main>
    </>
  );
}
