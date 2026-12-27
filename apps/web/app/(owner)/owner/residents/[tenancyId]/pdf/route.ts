import { NextResponse } from 'next/server';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadTenantDetails } from '@/lib/tenant-details';
import { tenantPdf } from '@/lib/tenant-pdf';

/**
 * One resident's details and documents, for the owner only. The download and every document in it
 * are written down first; only then may the owner's own session read the files. Nothing is stored.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ tenancyId: string }> }) {
  const [{ tenancyId }] = await Promise.all([params, requireOwner()]);
  const supabase = await createClient();
  const details = await loadTenantDetails(supabase, tenancyId);
  if (!details) return new NextResponse('Not found', { status: 404 });
  const { data: docs, error } = await supabase.rpc('log_tenant_pdf', { p_tenancy_id: tenancyId });
  if (error) return new NextResponse('Not allowed', { status: 403 });
  const files = await Promise.all(
    docs.map(async (d) => {
      const { data } = await supabase.storage.from('ids').download(d.storage_path);
      return {
        type: d.doc_type,
        contentType: d.content_type,
        bytes: data ? new Uint8Array(await data.arrayBuffer()) : null,
      };
    }),
  );
  const bytes = await tenantPdf(details, files);
  const name = details.name.replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').trim() || 'Resident';
  const plain = name.replace(/[^\x20-\x7e]+/g, '').trim() || 'Resident';
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${plain}.pdf"; filename*=UTF-8''${encodeURIComponent(`${name}.pdf`)}`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
