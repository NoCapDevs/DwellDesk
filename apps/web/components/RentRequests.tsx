import Link from 'next/link';
import { Card } from '@dwelldesk/ui';
import { BillPill, Notice, Rows, type Row } from '@/components/RentBits';
import { sentOf, type DeskRequest, type RentDesk } from '@/lib/rent-desk';
import { billName, FLAG, inr, verdict } from '@/lib/rent-words';
import type { Places } from '@/lib/places';
import { whenIn } from '@/lib/when';

/** Payments that came in, on the owner's Home: to approve, with the warden, or with the resident. */
export function RentRequests({
  desk,
  places,
  warden,
}: {
  desk: RentDesk;
  places: Places;
  warden: string | null;
}) {
  const mine = desk.requests.filter((r) => r.owner_turn);
  const flagged = desk.requests.filter((r) => !r.owner_turn && r.flag !== null);
  const waiting = desk.requests.filter((r) => !r.owner_turn && r.flag === null);
  const card = (r: DeskRequest) => (
    <li key={r.id}>
      <RequestCard
        r={r}
        who={places.get(r.tenancy_id)}
        warden={warden}
        hasWarden={desk.has_warden}
      />
    </li>
  );
  return (
    <>
      <section aria-labelledby="approve-h" className="space-y-2">
        <h2 id="approve-h" className="text-lg font-bold text-ink">
          Rent to approve{mine.length > 0 && ` · ${mine.length}`}
        </h2>
        {mine.length === 0 ? (
          <Card>
            <p className="text-base">Nothing to approve. New payments come here.</p>
          </Card>
        ) : (
          <ul className="space-y-2">{mine.map(card)}</ul>
        )}
      </section>
      {flagged.length > 0 && (
        <section aria-labelledby="flags-h" className="space-y-2">
          <h2 id="flags-h" className="text-lg font-bold text-ink">
            Flagged, with your warden · {flagged.length}
          </h2>
          <ul className="space-y-2">{flagged.map(card)}</ul>
        </section>
      )}
      {waiting.length > 0 && (
        <section aria-labelledby="rest-h" className="space-y-2">
          <h2 id="rest-h" className="text-lg font-bold text-ink">
            Waiting for the resident · {waiting.length}
          </h2>
          <ul className="space-y-2">{waiting.map(card)}</ul>
        </section>
      )}
    </>
  );
}

function RequestCard({
  r,
  who,
  warden,
  hasWarden,
}: {
  r: DeskRequest;
  who: { name: string; place: string } | undefined;
  warden: string | null;
  hasWarden: boolean;
}) {
  const name = who?.name ?? 'Resident';
  const says = verdict(sentOf(r), name, hasWarden, warden);
  const rows: Row[] = [[billName(r.bill), inr(r.total)]];
  if (r.paid > 0) rows.push(['Already approved', `−${inr(r.paid)}`]);
  if (r.cash > 0)
    rows.push([`Cash recorded by ${r.cash_by ?? warden ?? 'your warden'}`, inr(r.cash)]);
  const at = r.sent_at ?? r.cash_at;
  return (
    <Link href={`/owner/rent/${r.invoice_id}`} className="block">
      <Card className="space-y-2 p-3">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <b className="block font-heading text-base">{name}</b>
            <span className="block text-sm text-ink-muted">{who?.place ?? 'Moved out'}</span>
          </span>
          <BillPill state={r.state} />
        </span>
        <Rows rows={rows} />
        <Notice tone={says.tone}>
          {r.flag?.reply ? (
            <>
              <b>
                {r.flag.reply.by ?? 'Your warden'} replied
                {r.flag.reply.closed ? '' : ', not yet closed'}:
              </b>{' '}
              {r.flag.reply.note}
            </>
          ) : r.flag ? (
            <>
              <b>{FLAG[r.flag.reason]}.</b> {r.flag.note}
            </>
          ) : (
            says.text
          )}
        </Notice>
        <span className="flex items-center justify-between gap-2 text-sm text-ink-muted">
          <span>{at ? `${r.sent_at ? 'Sent' : 'Recorded'} ${whenIn(at)}` : ''}</span>
          <b className="text-base text-primary">{r.owner_turn ? 'Check →' : 'Open →'}</b>
        </span>
      </Card>
    </Link>
  );
}

/** Collected + to approve + not paid = all of the month's bills. */
export function MonthFigures({ month: m }: { month: RentDesk['month'] }) {
  return (
    <dl className="grid grid-cols-3 gap-2 text-center">
      {(
        [
          ['Collected', m.collected, 'text-ok'],
          ['To approve', m.waiting, 'text-notice'],
          ['Not paid', m.due, 'text-due'],
        ] as const
      ).map(([label, amount, tone]) => (
        <div key={label} className="flex flex-col-reverse">
          <dt className="text-sm text-ink-muted">{label}</dt>
          {/* ₹10 lakh and more in smaller letters: a column is about 100px on a 360px phone. */}
          <dd
            className={`num font-bold ${tone} ${inr(amount).length > 9 ? 'text-base' : 'text-xl'}`}
          >
            {inr(amount)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
