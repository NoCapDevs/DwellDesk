import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate } from '@dwelldesk/core';
import { Card } from '@dwelldesk/ui';
import { NoticeAdvice, NoticeRequest, SettleForm, SettlementSummary } from '@/components/MoveOut';
import { businessToday } from '@/lib/bed-board';
import { loadMoveOut } from '@/lib/move-out';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { confirmNotice, dismissNotice, settleMoveOut } from './actions';

export const metadata: Metadata = { title: 'Move-out' };

export default async function MoveOutPage({ params }: { params: Promise<{ tenancyId: string }> }) {
  const { tenancyId } = await params;
  const ctx = await requireOwner();
  if (!ctx.current || !/^[0-9a-f-]{36}$/i.test(tenancyId)) notFound();
  const today = businessToday();
  const v = await loadMoveOut(await createClient(), ctx.current.id, tenancyId, today);
  if (!v) notFound();

  return (
    <div className="space-y-4">
      <div>
        <Link href="/owner/beds" className="text-base font-semibold text-brand-700">
          ← Beds
        </Link>
        <h1 className="text-2xl font-extrabold text-brand-900">{v.name}: move-out</h1>
        <p className="text-base text-ink-muted">Joined {formatDate(v.joinDate, true)}</p>
      </div>

      {v.settlement ? (
        <SettlementSummary s={v.settlement} />
      ) : v.leavingOn ? (
        <>
          <Card className="space-y-2">
            <p className="text-lg font-bold">Leaving {formatDate(v.leavingOn, true)}</p>
            <NoticeAdvice v={v} leavingOn={v.leavingOn} givenOn={v.noticeGivenOn ?? v.leavingOn} />
          </Card>
          <SettleForm v={v} today={today} action={settleMoveOut} />
        </>
      ) : v.requestOn ? (
        <NoticeRequest v={v} confirm={confirmNotice} dismiss={dismissNotice} />
      ) : (
        <Card>
          <p className="text-base">No leaving date yet. Set it from their bed on the Beds tab.</p>
        </Card>
      )}
    </div>
  );
}
