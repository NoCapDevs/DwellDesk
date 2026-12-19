import type { Metadata } from 'next';
import {
  addMonthsClamped,
  formatDate,
  formatINR,
  localDate,
  todayInKolkata,
  type Paise,
} from '@dwelldesk/core';
import { Card, Wordmark } from '@dwelldesk/ui';
import { EnquiryForm } from '@/components/EnquiryForm';
import { submitEnquiry } from '@/lib/enquiry-actions';
import { loadEnquiryView, PG_TYPE_LABEL, sharing } from '@/lib/enquiries';

export const metadata: Metadata = {
  title: 'Rooms and rent',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Desk QR page (roadmap 1.9): a PG's free beds and an enquiry form. No account. */
export default async function EnquiryPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await loadEnquiryView(token);
  if (!v) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-8 px-5 py-8">
        <Wordmark size={34} />
        <Card className="space-y-2">
          <h1 className="text-xl font-bold">This page isn’t available</h1>
          <p className="text-base">Ask the PG for their current QR code.</p>
        </Card>
      </main>
    );
  }

  const first = `${todayInKolkata(new Date()).slice(0, 7)}-01`;
  const months: [string, string][] = [0, 1, 2, 3, 4, 5].map((n) => {
    const d = addMonthsClamped(localDate(first), n);
    return [d, `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`];
  });
  const place = [v.area, v.city].filter(Boolean).join(', ');

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 py-8">
      <Wordmark size={30} />
      <div className="space-y-1">
        <p className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
          {v.pg_type ? `${PG_TYPE_LABEL[v.pg_type]} · ` : ''}
          {place}
        </p>
        <h1 className="text-[1.75rem] font-bold leading-tight">{v.pg_name}</h1>
      </div>

      <section aria-labelledby="rooms-h" className="space-y-2">
        <h2 id="rooms-h" className="text-lg font-bold">
          Rooms
        </h2>
        {v.types.map((t) => (
          <Card key={t.beds} className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-bold">{sharing(t.beds)}</p>
                {t.rent !== null && (
                  <p className="text-base">
                    <span className="num font-semibold">{formatINR(t.rent as Paise)}</span>
                    <span className="text-ink-muted">/month</span>
                  </p>
                )}
              </div>
              <span
                className={`rounded-full px-3 py-1 text-sm font-bold ${
                  t.free_now > 0 ? 'bg-ok-tint text-ok' : 'bg-ground text-ink-muted'
                }`}
              >
                {t.free_now > 0
                  ? `${t.free_now} free now`
                  : t.opens_on
                    ? `Opens ${formatDate(localDate(t.opens_on))}`
                    : 'Full'}
              </span>
            </div>
            {t.amenities.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {t.amenities.map((a) => (
                  <li key={a} className="rounded-full bg-ground px-3 py-1 text-sm font-semibold">
                    ✓ {a}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </section>

      <Card className="grid grid-cols-3 gap-2 text-center">
        <Fact
          label="Deposit"
          value={v.deposit_months ? `${v.deposit_months} months’ rent` : 'None'}
        />
        <Fact label="Notice" value={`${v.notice_days} days`} />
        <Fact label="Lock-in" value={v.lock_in_months ? `${v.lock_in_months} months` : 'None'} />
      </Card>

      {v.house_rules && (
        <details className="rounded-card border border-line bg-surface p-4">
          <summary className="min-h-tap cursor-pointer text-base font-semibold">
            House rules
          </summary>
          <p className="mt-2 whitespace-pre-line text-base">{v.house_rules}</p>
        </details>
      )}

      <EnquiryForm
        token={token}
        pgName={v.pg_name}
        roomTypes={v.types.map((t) => t.beds)}
        months={months}
        optInWording={v.opt_in_wording}
        action={submitEnquiry}
      />
    </main>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-sm text-ink-muted">{label}</p>
      <p className="text-base font-bold">{value}</p>
    </div>
  );
}
