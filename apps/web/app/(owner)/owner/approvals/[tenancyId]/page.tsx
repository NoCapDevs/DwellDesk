import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate, formatPhone } from '@dwelldesk/core';
import { Card, StatusPill } from '@dwelldesk/ui';
import { approve, askForNewId, cancelApplication, viewId } from './actions';
import { prepareReminders } from '@/app/(owner)/owner/rent/actions';
import { DownloadPdf } from '@/components/DownloadPdf';
import { ApproveForm, AskAgainForm, CancelForm, ViewIdButton } from '@/components/Approval';
import { RemindButton } from '@/components/Reminders';
import { loadApplication } from '@/lib/approvals';
import { businessToday } from '@/lib/bed-board';
import { idTypeLabel } from '@/lib/joining';
import { loadApprovalLine } from '@/lib/rate-decisions';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadTenantDetails } from '@/lib/tenant-details';

export const metadata: Metadata = { title: 'New resident' };

const ID_STATUS: Record<
  string,
  { text: string; tone: 'good' | 'warn' | 'attention' | 'neutral' | 'bad' }
> = {
  awaiting_file: { text: 'Not arrived', tone: 'warn' },
  uploaded: { text: 'To check', tone: 'attention' },
  accepted: { text: 'Accepted', tone: 'good' },
  rejected: { text: 'Asked for a new one', tone: 'warn' },
  deleted: { text: 'Deleted', tone: 'neutral' },
};

const safePhone = (p: string) => {
  try {
    return formatPhone(p);
  } catch {
    return p;
  }
};

export default async function ApplicationPage({
  params,
}: {
  params: Promise<{ tenancyId: string }>;
}) {
  const { tenancyId } = await params;
  const ctx = await requireOwner();
  if (!ctx.current || !/^[0-9a-f-]{36}$/i.test(tenancyId)) notFound();
  const supabase = await createClient();
  const a = await loadApplication(supabase, ctx.current.id, tenancyId);
  if (!a) notFound();
  const more = await loadTenantDetails(supabase, tenancyId);
  const approval = a.status === 'active' ? await loadApprovalLine(supabase, tenancyId) : null;
  const docStatus = a.doc
    ? (ID_STATUS[a.doc.status] ?? ID_STATUS.awaiting_file!)
    : ID_STATUS.awaiting_file!;

  return (
    <div className="space-y-4">
      <div>
        <Link href="/owner/approvals" className="text-base font-semibold text-primary">
          ← New residents
        </Link>
        <h1 className="text-2xl font-bold text-ink">{a.name}</h1>
        <p className="text-base text-ink-muted">
          {a.place} · from {formatDate(a.joinDate, true)}
        </p>
      </div>

      {approval && (
        <Card className="space-y-1">
          <p className="text-base font-semibold">{approval.text}</p>
          {approval.waiting && (
            <Link
              href="/owner/approvals"
              className="flex min-h-tap items-center text-base font-semibold text-primary"
            >
              Approve on New residents →
            </Link>
          )}
        </Card>
      )}

      <Card className="space-y-1">
        <a href={`tel:${a.phone}`} className="block text-base font-semibold text-primary">
          {safePhone(a.phone)}
        </a>
        {a.email && <p className="text-base">{a.email}</p>}
        {more?.home_town && <p className="text-base">From {more.home_town}</p>}
        {more?.work && <p className="text-base">{more.work}</p>}
        {more?.family_name && (
          <p className="text-base">
            Family: {more.family_name}
            {more.family_relation ? ` (${more.family_relation})` : ''}
            {more.family_phone ? `, ${safePhone(more.family_phone)}` : ''}
          </p>
        )}
        {a.consent && (
          <p className="text-sm text-ink-muted">
            Agreed to the privacy notice ({a.consent.version})
            {a.consent.rules ? ' and house rules' : ''} on{' '}
            {new Date(a.consent.acceptedAt).toLocaleString('en-IN', {
              timeZone: 'Asia/Kolkata',
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </p>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-base font-semibold">{a.doc ? idTypeLabel(a.doc.type) : 'ID'}</p>
          <StatusPill tone={docStatus.tone}>{docStatus.text}</StatusPill>
        </div>
        {a.doc?.reason && a.doc.status === 'rejected' && (
          <p className="text-base">You said: {a.doc.reason}</p>
        )}
        {a.doc && ['uploaded', 'accepted', 'rejected'].includes(a.doc.status) && (
          <ViewIdButton
            docId={a.doc.id}
            isPdf={a.doc.contentType === 'application/pdf'}
            view={viewId}
          />
        )}
      </Card>

      {more && <DownloadPdf tenancyId={a.tenancyId} />}

      {a.status === 'pending' ? (
        <>
          <ApproveForm
            tenancyId={a.tenancyId}
            rent={a.rent}
            deposit={a.deposit}
            canApprove={a.doc?.status === 'uploaded'}
            action={approve}
          />
          {a.doc?.status === 'uploaded' && (
            <AskAgainForm tenancyId={a.tenancyId} action={askForNewId} />
          )}
          <CancelForm tenancyId={a.tenancyId} action={cancelApplication} />
        </>
      ) : a.status === 'active' ? (
        <>
          <Card className="space-y-3">
            <p className="text-lg font-bold">On DwellDesk</p>
            <p className="text-base">Send them their page for rent and complaints.</p>
            <RemindButton
              tenancyIds={[a.tenancyId]}
              prepare={prepareReminders}
              label="Send their page on WhatsApp"
              primary
            />
          </Card>
          {a.joinDate > businessToday() && (
            <CancelForm tenancyId={a.tenancyId} action={cancelApplication} />
          )}
        </>
      ) : (
        <Card>
          <p className="text-base">This booking was cancelled.</p>
        </Card>
      )}
    </div>
  );
}
