import { formatDate, formatINR, rupeesInWords } from '@dwelldesk/core';
import { Card } from '@dwelldesk/ui';
import { PrintButton } from '@/components/PrintButton';
import type { Receipt } from '@/lib/receipt';

/** One receipt, laid out to read well on a phone and to print on A4. */
export function ReceiptView({ r }: { r: Receipt }) {
  return (
    <div className="space-y-4">
      <Card className="space-y-4 print:border-0 print:p-0 print:shadow-none">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Receipt</p>
            <h1 className="text-xl font-extrabold text-brand-900">{r.pgName}</h1>
            <p className="text-base">{r.building}</p>
            {r.address && <p className="text-sm text-ink-muted">{r.address}</p>}
          </div>
          <div className="shrink-0 text-right">
            <p className="num text-lg font-bold">{r.number}</p>
            <p className="text-sm text-ink-muted">{formatDate(r.issuedOn, true)}</p>
          </div>
        </div>

        {r.cancelled && (
          <p className="rounded-xl border border-danger p-3 text-base font-bold text-danger">
            Cancelled: this payment was marked as not received.
          </p>
        )}

        <div className="space-y-1 border-t border-line pt-4">
          <p className="text-base">
            Received from <span className="font-semibold">{r.tenantName}</span>
            {r.place ? ` (${r.place})` : ''}
          </p>
          <p className={`num text-3xl font-extrabold ${r.cancelled ? 'line-through' : ''}`}>
            {formatINR(r.amount)}
          </p>
          <p className="text-base">{rupeesInWords(r.amount)}</p>
        </div>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-line pt-4 text-base">
          <dt className="text-ink-muted">Paid on</dt>
          <dd>{formatDate(r.paidOn, true)}</dd>
          <dt className="text-ink-muted">Paid by</dt>
          <dd>{r.method === 'cash' ? 'Cash' : 'UPI'}</dd>
          {r.upiRef && (
            <>
              <dt className="text-ink-muted">UPI reference</dt>
              <dd className="num break-all">{r.upiRef}</dd>
            </>
          )}
        </dl>
        <p className="text-sm text-ink-muted">Made with DwellDesk. No signature needed.</p>
      </Card>
      <PrintButton />
    </div>
  );
}
