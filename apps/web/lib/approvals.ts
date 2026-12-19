import { localDate, type LocalDate, type Paise } from '@dwelldesk/core';
import type { Supabase } from '@/lib/supabase/server';

/** Owner review of joining applications (1.9). RLS: owner only for IDs and consents. */
export interface ApplicationSummary {
  tenancyId: string;
  name: string;
  place: string;
  joinDate: LocalDate;
  idStatus: 'awaiting_file' | 'uploaded' | 'accepted' | 'rejected' | 'replaced' | 'deleted' | null;
}

export interface Application extends ApplicationSummary {
  status: 'pending' | 'active' | 'cancelled';
  phone: string;
  email: string | null;
  rent: Paise | null;
  deposit: Paise | null;
  consent: { version: string; acceptedAt: string; rules: string | null } | null;
  doc: {
    id: string;
    type: string;
    status: string;
    uploadedAt: string | null;
    reason: string | null;
    contentType: string | null;
  } | null;
}

const select =
  'id, status, join_date, tenants(full_name, phone, email), bed_assignments(beds(label, rooms(name))), id_documents(id, doc_type, status, uploaded_at, reject_reason, content_type, created_at), consents(notice_version, accepted_at, rules_text), invites(monthly_rent, deposit)';

type Row = {
  id: string;
  status: 'pending' | 'active' | 'cancelled';
  join_date: string;
  tenants: { full_name: string; phone: string; email: string | null } | null;
  bed_assignments: { beds: { label: string; rooms: { name: string } | null } | null }[];
  id_documents: {
    id: string;
    doc_type: string;
    status: Application['idStatus'];
    uploaded_at: string | null;
    reject_reason: string | null;
    content_type: string | null;
    created_at: string;
  }[];
  consents: { notice_version: string; accepted_at: string; rules_text: string | null }[];
  invites: { monthly_rent: number | null; deposit: number | null }[];
};

function toApplication(r: Row): Application {
  const bed = r.bed_assignments[0]?.beds;
  const docs = [...r.id_documents]
    .filter((d) => d.status !== 'replaced')
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const doc = docs[0] ?? null;
  const consent = r.consents[0] ?? null;
  const invite = r.invites[0] ?? null;
  return {
    tenancyId: r.id,
    status: r.status,
    name: r.tenants?.full_name ?? 'New resident',
    phone: r.tenants?.phone ?? '',
    email: r.tenants?.email ?? null,
    place: bed ? `Room ${bed.rooms?.name ?? ''} · ${bed.label}` : '',
    joinDate: localDate(r.join_date),
    idStatus: doc?.status ?? null,
    rent: (invite?.monthly_rent ?? null) as Paise | null,
    deposit: (invite?.deposit ?? null) as Paise | null,
    consent: consent
      ? {
          version: consent.notice_version,
          acceptedAt: consent.accepted_at,
          rules: consent.rules_text,
        }
      : null,
    doc: doc
      ? {
          id: doc.id,
          type: doc.doc_type,
          status: doc.status ?? '',
          uploadedAt: doc.uploaded_at,
          reason: doc.reject_reason,
          contentType: doc.content_type,
        }
      : null,
  };
}

export async function loadApplications(
  supabase: Supabase,
  propertyId: string,
): Promise<ApplicationSummary[]> {
  const { data, error } = await supabase
    .from('tenancies')
    .select(select)
    .eq('property_id', propertyId)
    .eq('status', 'pending')
    .order('join_date');
  if (error) throw error;
  return (data as unknown as Row[]).map(toApplication);
}

export async function loadApplication(
  supabase: Supabase,
  propertyId: string,
  tenancyId: string,
): Promise<Application | null> {
  const { data, error } = await supabase
    .from('tenancies')
    .select(select)
    .eq('property_id', propertyId)
    .eq('id', tenancyId)
    .maybeSingle();
  if (error) throw error;
  return data ? toApplication(data as unknown as Row) : null;
}
