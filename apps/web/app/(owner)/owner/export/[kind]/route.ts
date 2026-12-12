import { NextResponse } from 'next/server';
import { buildExport, EXPORT_KINDS, type ExportKind } from '@/lib/export';
import { businessToday } from '@/lib/bed-board';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/** Owner-only CSV download. The audit entry is written before the file is built. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const ctx = await requireOwner();
  if (!ctx.current || !(EXPORT_KINDS as readonly string[]).includes(kind)) {
    return new NextResponse('Not found', { status: 404 });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc('log_export', {
    p_property_id: ctx.current.id,
    p_kind: kind,
  });
  if (error) return new NextResponse('Not allowed', { status: 403 });
  const csv = await buildExport(supabase, ctx.current.id, kind as ExportKind);
  const slug =
    ctx.current.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'building';
  return new NextResponse(`﻿${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${slug}-${kind}-${businessToday()}.csv"`,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
