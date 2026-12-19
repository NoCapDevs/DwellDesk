import { DeskQr, Enquiries } from '@/components/Enquiries';
import { businessToday } from '@/lib/bed-board';
import { setEnquiryStatus } from '@/lib/enquiry-actions';
import { loadEnquiries } from '@/lib/enquiries';
import { createClient } from '@/lib/supabase/server';

/** Enquiries for one PG (owner and its wardens). */
export async function EnquiriesScreen({
  propertyId,
  pgName,
  bedsHref,
}: {
  propertyId: string;
  pgName: string;
  bedsHref: string;
}) {
  const supabase = await createClient();
  const [{ data: token, error }, enquiries] = await Promise.all([
    supabase.rpc('enquiry_token', { p_property_id: propertyId }),
    loadEnquiries(supabase, propertyId),
  ]);
  if (error) throw error;
  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <h1 className="text-2xl font-bold text-ink">Enquiries</h1>
        <p className="text-base text-ink-muted">People who asked about a room at {pgName}.</p>
      </div>
      <DeskQr token={token} pgName={pgName} />
      <div className="print:hidden">
        <Enquiries
          enquiries={enquiries}
          today={businessToday()}
          bedsHref={bedsHref}
          action={setEnquiryStatus}
        />
      </div>
    </div>
  );
}
